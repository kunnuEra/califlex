package com.califlex.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import java.util.Locale;

public class RunTrackerService extends Service implements SensorEventListener {

    public static final String ACTION_START = "com.califlex.app.RUN_START";
    public static final String ACTION_RESUME = "com.califlex.app.RUN_RESUME";
    public static final String ACTION_PAUSE = "com.califlex.app.RUN_PAUSE";
    public static final String ACTION_STOP = "com.califlex.app.RUN_STOP";

    private static final String CHANNEL_ID = "califlex_run";
    private static final int NOTIF_ID = 4201;
    private static final String PREFS = "califlex_run";
    private static final String KEY_RUNNING = "running";
    private static final String KEY_PAUSED = "paused";
    private static final String KEY_STEPS = "steps";
    private static final String KEY_BASELINE = "baseline";
    private static final String KEY_START_MS = "start_ms";
    private static final String KEY_PAUSED_MS = "paused_ms";
    private static final String KEY_PAUSED_AT = "paused_at";
    private static final String KEY_HAS_STEP_COUNTER = "has_step_counter";
    private static final String KEY_DISTANCE_KM = "distance_km";
    private static final String KEY_HAS_LOCATION = "has_location";
    private static final String KEY_PATH = "path";
    private static final String KEY_PATH_COUNT = "path_count";
    private static final String KEY_SUSPICIOUS = "suspicious";
    private static final String KEY_LAST_LAT = "last_lat_bits";
    private static final String KEY_LAST_LON = "last_lon_bits";
    private static final String KEY_LAST_LOC_MS = "last_loc_ms";
    private static final int MAX_PATH_POINTS = 600;

    private SensorManager sensorManager;
    private Sensor stepCounter;
    private Sensor accelerometer;
    private LocationManager locationManager;
    private PowerManager.WakeLock wakeLock;
    private Handler handler;
    private Runnable ticker;
    private boolean sensorRegistered = false;
    private boolean locationRegistered = false;
    private long lastGpsFixAt = 0L;
    private float baseline = -1f;
    private float lp = 9.8f;
    private float avg = 9.8f;
    private boolean above = false;
    private long lastStepAt = 0;
    private long lastNotifAt = 0;

    private final LocationListener locationListener = new LocationListener() {
        @Override
        public void onLocationChanged(Location location) {
            handleLocation(location);
        }

        @Override
        public void onStatusChanged(String provider, int status, Bundle extras) {}

        @Override
        public void onProviderEnabled(String provider) {}

        @Override
        public void onProviderDisabled(String provider) {}
    };

    public static JSObject snapshot(Context ctx) {
        SharedPreferences p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        JSObject o = new JSObject();
        o.put("running", p.getBoolean(KEY_RUNNING, false));
        o.put("paused", p.getBoolean(KEY_PAUSED, false));
        o.put("steps", p.getInt(KEY_STEPS, 0));
        o.put("elapsedSec", elapsedSec(p));
        o.put("hasStepCounter", p.getBoolean(KEY_HAS_STEP_COUNTER, false));
        o.put("distanceKm", p.getFloat(KEY_DISTANCE_KM, 0f));
        o.put("hasLocation", p.getBoolean(KEY_HAS_LOCATION, false));
        o.put("locationPrecise", hasFineLocation(ctx));
        o.put("pathCount", p.getInt(KEY_PATH_COUNT, 0));
        o.put("suspicious", p.getInt(KEY_SUSPICIOUS, 0));
        return o;
    }

    private static boolean hasFineLocation(Context ctx) {
        return ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    public static String pathString(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_PATH, "");
    }

    private static int elapsedSec(SharedPreferences p) {
        long start = p.getLong(KEY_START_MS, 0L);
        if (start <= 0L) return 0;
        long pausedMs = p.getLong(KEY_PAUSED_MS, 0L);
        long pausedAt = p.getLong(KEY_PAUSED_AT, 0L);
        long end = pausedAt > 0L ? pausedAt : System.currentTimeMillis();
        return (int) Math.max(0L, (end - start - pausedMs) / 1000L);
    }

    private SharedPreferences prefs() {
        return getSharedPreferences(PREFS, MODE_PRIVATE);
    }

    private boolean isRunning() {
        return prefs().getBoolean(KEY_RUNNING, false);
    }

    private boolean isPaused() {
        return prefs().getBoolean(KEY_PAUSED, false);
    }

    private int getSteps() {
        return prefs().getInt(KEY_STEPS, 0);
    }

    @Override
    public void onCreate() {
        super.onCreate();
        createChannel();
        sensorManager = (SensorManager) getSystemService(SENSOR_SERVICE);
        if (sensorManager != null) {
            stepCounter = sensorManager.getDefaultSensor(Sensor.TYPE_STEP_COUNTER);
            accelerometer = sensorManager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER);
        }
        locationManager = (LocationManager) getSystemService(LOCATION_SERVICE);
        PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
        if (pm != null) {
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "CaliFlex:RunTracker");
            wakeLock.setReferenceCounted(false);
        }
        handler = new Handler(Looper.getMainLooper());
        ticker = new Runnable() {
            @Override
            public void run() {
                if (isRunning() && !isPaused()) {
                    updateNotification(true);
                    handler.postDelayed(this, 1000L);
                }
            }
        };
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : null;
        if (action == null) {
            if (isRunning()) {
                startForegroundTracking();
                if (!isPaused()) {
                    registerSensors();
                    registerLocation();
                    acquireWake();
                    startTicker();
                }
                updateNotification(true);
            } else {
                stopSelf();
            }
            return START_STICKY;
        }
        switch (action) {
            case ACTION_START:
                startFresh();
                return START_STICKY;
            case ACTION_RESUME:
                if (!isRunning()) {
                    startFresh();
                } else {
                    resumeTracking();
                }
                return START_STICKY;
            case ACTION_PAUSE:
                if (!isRunning()) {
                    stopSelf();
                    return START_NOT_STICKY;
                }
                pauseTracking();
                return START_STICKY;
            case ACTION_STOP:
                stopTracking();
                return START_NOT_STICKY;
            default:
                if (!isRunning()) stopSelf();
                return START_STICKY;
        }
    }

    private void startFresh() {
        long now = System.currentTimeMillis();
        SharedPreferences.Editor e = prefs().edit();
        e.putBoolean(KEY_RUNNING, true);
        e.putBoolean(KEY_PAUSED, false);
        e.putInt(KEY_STEPS, 0);
        e.putFloat(KEY_BASELINE, -1f);
        e.putLong(KEY_START_MS, now);
        e.putLong(KEY_PAUSED_MS, 0L);
        e.putLong(KEY_PAUSED_AT, 0L);
        e.putFloat(KEY_DISTANCE_KM, 0f);
        e.putBoolean(KEY_HAS_LOCATION, false);
        e.putString(KEY_PATH, "");
        e.putInt(KEY_PATH_COUNT, 0);
        e.putInt(KEY_SUSPICIOUS, 0);
        e.putLong(KEY_LAST_LAT, 0L);
        e.putLong(KEY_LAST_LON, 0L);
        e.putLong(KEY_LAST_LOC_MS, 0L);
        e.apply();
        baseline = -1f;
        lp = 9.8f;
        avg = 9.8f;
        above = false;
        lastStepAt = 0L;
        lastGpsFixAt = 0L;
        startForegroundTracking();
        registerSensors();
        registerLocation();
        acquireWake();
        startTicker();
        updateNotification(true);
    }

    private void resumeTracking() {
        SharedPreferences p = prefs();
        if (!p.getBoolean(KEY_RUNNING, false)) {
            startFresh();
            return;
        }
        if (p.getBoolean(KEY_PAUSED, false)) {
            long now = System.currentTimeMillis();
            long pausedAt = p.getLong(KEY_PAUSED_AT, now);
            long pausedMs = p.getLong(KEY_PAUSED_MS, 0L) + Math.max(0L, now - pausedAt);
            p.edit().putBoolean(KEY_PAUSED, false).putLong(KEY_PAUSED_MS, pausedMs).putLong(KEY_PAUSED_AT, 0L).apply();
        }
        startForegroundTracking();
        registerSensors();
        registerLocation();
        acquireWake();
        startTicker();
        updateNotification(true);
    }

    private void pauseTracking() {
        SharedPreferences p = prefs();
        if (!p.getBoolean(KEY_RUNNING, false) || p.getBoolean(KEY_PAUSED, false)) return;
        p.edit()
            .putBoolean(KEY_PAUSED, true)
            .putLong(KEY_PAUSED_AT, System.currentTimeMillis())
            .putLong(KEY_LAST_LOC_MS, 0L)
            .apply();
        unregisterSensors();
        unregisterLocation();
        releaseWake();
        if (handler != null) handler.removeCallbacks(ticker);
        startForegroundTracking();
        updateNotification(true);
    }

    private void stopTracking() {
        unregisterSensors();
        unregisterLocation();
        releaseWake();
        if (handler != null) handler.removeCallbacks(ticker);
        prefs().edit().putBoolean(KEY_RUNNING, false).putBoolean(KEY_PAUSED, false).putLong(KEY_PAUSED_AT, 0L).apply();
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    private void startForegroundTracking() {
        Notification n = buildNotification();
        try {
            if (Build.VERSION.SDK_INT >= 34) {
                startForeground(
                    NOTIF_ID,
                    n,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_HEALTH | ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION
                );
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIF_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
            } else {
                startForeground(NOTIF_ID, n);
            }
        } catch (Exception e) {
            prefs().edit().putBoolean(KEY_RUNNING, false).apply();
            stopSelf();
        }
    }

    private void startTicker() {
        if (handler == null || ticker == null) return;
        handler.removeCallbacks(ticker);
        handler.postDelayed(ticker, 1000L);
    }

    @SuppressLint("WakelockTimeout")
    private void acquireWake() {
        if (wakeLock != null && !wakeLock.isHeld()) wakeLock.acquire();
    }

    private void releaseWake() {
        if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
    }

    private void registerSensors() {
        if (sensorManager == null || sensorRegistered || isPaused()) return;
        boolean canUseStepCounter =
            stepCounter != null &&
            (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q ||
                ContextCompat.checkSelfPermission(this, Manifest.permission.ACTIVITY_RECOGNITION) == PackageManager.PERMISSION_GRANTED);
        if (canUseStepCounter) {
            baseline = prefs().getFloat(KEY_BASELINE, -1f);
            sensorManager.registerListener(this, stepCounter, SensorManager.SENSOR_DELAY_NORMAL);
            sensorRegistered = true;
            prefs().edit().putBoolean(KEY_HAS_STEP_COUNTER, true).apply();
        } else if (accelerometer != null) {
            sensorManager.registerListener(this, accelerometer, SensorManager.SENSOR_DELAY_GAME);
            sensorRegistered = true;
            prefs().edit().putBoolean(KEY_HAS_STEP_COUNTER, false).apply();
        }
    }

    private void unregisterSensors() {
        if (sensorManager != null && sensorRegistered) {
            sensorManager.unregisterListener(this);
            sensorRegistered = false;
        }
    }

    private boolean hasLocationPermission() {
        return ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
            ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    private void registerLocation() {
        if (locationManager == null || locationRegistered || isPaused()) return;
        if (!hasLocationPermission()) return;
        boolean any = false;
        // Har provider alag try me: approximate location (coarse-only) me GPS
        // request SecurityException de sakta hai, par network provider chalta rahe.
        try {
            if (locationManager.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
                locationManager.requestLocationUpdates(
                    LocationManager.GPS_PROVIDER,
                    1000L,
                    2f,
                    locationListener,
                    Looper.getMainLooper()
                );
                any = true;
            }
        } catch (Exception e) {
            /* GPS unavailable for this permission/provider */
        }
        try {
            if (locationManager.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
                locationManager.requestLocationUpdates(
                    LocationManager.NETWORK_PROVIDER,
                    1000L,
                    2f,
                    locationListener,
                    Looper.getMainLooper()
                );
                any = true;
            }
        } catch (Exception e) {
            /* network provider unavailable */
        }
        locationRegistered = any;
    }

    private void unregisterLocation() {
        if (locationManager != null && locationRegistered) {
            locationManager.removeUpdates(locationListener);
            locationRegistered = false;
        }
    }

    private void handleLocation(Location loc) {
        if (loc == null || !isRunning() || isPaused()) return;
        String provider = loc.getProvider();
        long now = System.currentTimeMillis();
        if (LocationManager.GPS_PROVIDER.equals(provider)) {
            lastGpsFixAt = now;
        } else if (now - lastGpsFixAt < 15000L) {
            return;
        }
        float acc = loc.hasAccuracy() ? loc.getAccuracy() : 999f;
        if (Float.isNaN(acc) || Float.isInfinite(acc) || acc > 60f) return;

        double lat = loc.getLatitude();
        double lon = loc.getLongitude();
        long at = loc.getTime() > 0L ? loc.getTime() : now;
        SharedPreferences p = prefs();
        boolean hasFix = p.getBoolean(KEY_HAS_LOCATION, false);
        if (!hasFix) {
            p.edit()
                .putBoolean(KEY_HAS_LOCATION, true)
                .putFloat(KEY_DISTANCE_KM, 0f)
                .putString(KEY_PATH, "")
                .putInt(KEY_PATH_COUNT, 0)
                .putInt(KEY_SUSPICIOUS, 0)
                .putLong(KEY_LAST_LAT, Double.doubleToRawLongBits(lat))
                .putLong(KEY_LAST_LON, Double.doubleToRawLongBits(lon))
                .putLong(KEY_LAST_LOC_MS, at)
                .apply();
            appendPath(lat, lon);
            updateNotification(false);
            return;
        }

        long lastAt = p.getLong(KEY_LAST_LOC_MS, 0L);
        if (lastAt <= 0L || at - lastAt > 30000L) {
            p.edit()
                .putLong(KEY_LAST_LAT, Double.doubleToRawLongBits(lat))
                .putLong(KEY_LAST_LON, Double.doubleToRawLongBits(lon))
                .putLong(KEY_LAST_LOC_MS, at)
                .apply();
            return;
        }
        double lastLat = Double.longBitsToDouble(p.getLong(KEY_LAST_LAT, 0L));
        double lastLon = Double.longBitsToDouble(p.getLong(KEY_LAST_LON, 0L));
        double dKm = haversineKm(lastLat, lastLon, lat, lon);
        double dt = Math.max(1.0, (at - lastAt) / 1000.0);
        double speed = loc.hasSpeed() ? loc.getSpeed() : (dKm * 1000.0) / dt;
        double minMoveKm = Math.max(0.003, Math.min(0.015, acc * 0.0006));
        if (dKm < minMoveKm) return;

        SharedPreferences.Editor e = p.edit();
        if (speed > 12.0 || (dKm * 1000.0) / dt > 12.0) {
            e.putInt(KEY_SUSPICIOUS, p.getInt(KEY_SUSPICIOUS, 0) + 1);
        } else {
            e.putFloat(KEY_DISTANCE_KM, p.getFloat(KEY_DISTANCE_KM, 0f) + (float) dKm);
            appendPath(lat, lon);
        }
        e.putLong(KEY_LAST_LAT, Double.doubleToRawLongBits(lat));
        e.putLong(KEY_LAST_LON, Double.doubleToRawLongBits(lon));
        e.putLong(KEY_LAST_LOC_MS, at);
        e.apply();
        updateNotification(false);
    }

    private void appendPath(double lat, double lon) {
        SharedPreferences p = prefs();
        String cur = p.getString(KEY_PATH, "");
        int count = p.getInt(KEY_PATH_COUNT, 0);
        StringBuilder sb = new StringBuilder(cur == null ? "" : cur);
        if (sb.length() > 0) sb.append(';');
        sb.append(String.format(Locale.US, "%.6f,%.6f", lat, lon));
        count++;
        if (count > MAX_PATH_POINTS) {
            int idx = sb.indexOf(";");
            if (idx >= 0) sb.delete(0, idx + 1);
            count = MAX_PATH_POINTS;
        }
        p.edit().putString(KEY_PATH, sb.toString()).putInt(KEY_PATH_COUNT, count).apply();
    }

    private static double haversineKm(double lat1, double lon1, double lat2, double lon2) {
        double r = 6371.0;
        double dLat = Math.toRadians(lat2 - lat1);
        double dLon = Math.toRadians(lon2 - lon1);
        double a =
            Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(Math.toRadians(lat1)) * Math.cos(Math.toRadians(lat2)) *
            Math.sin(dLon / 2) * Math.sin(dLon / 2);
        return 2 * r * Math.asin(Math.min(1.0, Math.sqrt(a)));
    }

    @Override
    public void onSensorChanged(SensorEvent event) {
        if (!isRunning() || isPaused()) return;
        if (event.sensor.getType() == Sensor.TYPE_STEP_COUNTER) {
            float total = event.values[0];
            if (baseline < 0f || total < baseline) {
                baseline = total;
                prefs().edit().putFloat(KEY_BASELINE, baseline).apply();
            }
            int steps = Math.max(0, Math.round(total - baseline));
            setSteps(steps);
        } else if (event.sensor.getType() == Sensor.TYPE_ACCELEROMETER) {
            float x = event.values[0];
            float y = event.values[1];
            float z = event.values[2];
            float m = (float) Math.sqrt(x * x + y * y + z * z);
            lp = lp * 0.8f + m * 0.2f;
            avg = avg * 0.98f + lp * 0.02f;
            float thr = avg + 1.2f;
            long now = SystemClock.elapsedRealtime();
            if (!above && lp > thr) {
                above = true;
                if (now - lastStepAt > 250L) {
                    if (lp <= avg + 12f) setSteps(getSteps() + 1);
                    lastStepAt = now;
                }
            } else if (above && lp < avg) {
                above = false;
            }
        }
    }

    @Override
    public void onAccuracyChanged(Sensor sensor, int accuracy) {}

    private void setSteps(int steps) {
        if (steps == getSteps()) return;
        prefs().edit().putInt(KEY_STEPS, steps).apply();
        updateNotification(false);
    }

    private void updateNotification(boolean force) {
        if (!isRunning()) return;
        long now = SystemClock.elapsedRealtime();
        if (!force && now - lastNotifAt < 500L) return;
        lastNotifAt = now;
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (nm != null) nm.notify(NOTIF_ID, buildNotification());
    }

    private Notification buildNotification() {
        SharedPreferences p = prefs();
        int steps = p.getInt(KEY_STEPS, 0);
        boolean paused = p.getBoolean(KEY_PAUSED, false);
        int sec = elapsedSec(p);
        float km = p.getFloat(KEY_DISTANCE_KM, 0f);
        String time = String.format(Locale.US, "%02d:%02d", sec / 60, sec % 60);
        String dist = String.format(Locale.US, "%.2f km", km);
        String title = steps + " steps";
        String text = paused
            ? "Paused - " + dist + " - " + time
            : dist + " - " + time + " - tracking in background";

        Intent open = new Intent(this, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent content = PendingIntent.getActivity(
            this,
            0,
            open,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        NotificationCompat.Builder b = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_run)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(text))
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setCategory(NotificationCompat.CATEGORY_WORKOUT)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setContentIntent(content);

        if (paused) {
            b.addAction(android.R.drawable.ic_media_play, "Resume", servicePendingIntent(ACTION_RESUME, 1));
        } else {
            b.addAction(android.R.drawable.ic_media_pause, "Pause", servicePendingIntent(ACTION_PAUSE, 1));
        }
        b.addAction(android.R.drawable.ic_menu_close_clear_cancel, "Stop", servicePendingIntent(ACTION_STOP, 2));
        return b.build();
    }

    private PendingIntent servicePendingIntent(String action, int requestCode) {
        Intent i = new Intent(this, RunTrackerService.class).setAction(action);
        return PendingIntent.getService(
            this,
            requestCode,
            i,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null && nm.getNotificationChannel(CHANNEL_ID) == null) {
                NotificationChannel ch = new NotificationChannel(
                    CHANNEL_ID,
                    "Run tracking",
                    NotificationManager.IMPORTANCE_LOW
                );
                ch.setDescription("Live step count while a run or walk is active");
                ch.setShowBadge(false);
                ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
                nm.createNotificationChannel(ch);
            }
        }
    }

    @Override
    public void onDestroy() {
        unregisterSensors();
        unregisterLocation();
        releaseWake();
        if (handler != null && ticker != null) handler.removeCallbacks(ticker);
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
