package com.califlex.app;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.ArrayList;
import java.util.List;

@CapacitorPlugin(
    name = "RunTracker",
    permissions = {
        @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS }),
        @Permission(alias = "activity", strings = { Manifest.permission.ACTIVITY_RECOGNITION }),
        @Permission(
            alias = "location",
            strings = { Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION }
        )
    }
)
public class RunTrackerPlugin extends Plugin {

    @PluginMethod
    public void start(PluginCall call) {
        ensurePermissionsAndStart(call);
    }

    private boolean hasLocation() {
        return (
            ContextCompat.checkSelfPermission(getContext(), Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
            ContextCompat.checkSelfPermission(getContext(), Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
        );
    }

    private void ensurePermissionsAndStart(PluginCall call) {
        List<String> needed = new ArrayList<>();
        if (!hasLocation()) {
            needed.add("location");
        }
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            needed.add("notifications");
        }
        if (Build.VERSION.SDK_INT >= 29 && getPermissionState("activity") != PermissionState.GRANTED) {
            needed.add("activity");
        }
        if (!needed.isEmpty()) {
            requestPermissionForAliases(needed.toArray(new String[0]), call, "permissionsCallback");
            return;
        }
        startService(call);
    }

    @PermissionCallback
    private void permissionsCallback(PluginCall call) {
        if (!hasLocation()) {
            call.reject("Location permission is required for real distance tracking");
            return;
        }
        if (Build.VERSION.SDK_INT >= 29 && getPermissionState("activity") != PermissionState.GRANTED) {
            call.reject("ACTIVITY_RECOGNITION permission is required for step counting");
            return;
        }
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            call.reject("Notification permission is required for the live step notification");
            return;
        }
        startService(call);
    }

    private void startService(PluginCall call) {
        boolean reset = Boolean.TRUE.equals(call.getBoolean("reset", false));
        Intent i = new Intent(getContext(), RunTrackerService.class);
        i.setAction(reset ? RunTrackerService.ACTION_START : RunTrackerService.ACTION_RESUME);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            getContext().startForegroundService(i);
        } else {
            getContext().startService(i);
        }
        call.resolve(RunTrackerService.snapshot(getContext()));
    }

    @PluginMethod
    public void pause(PluginCall call) {
        Intent i = new Intent(getContext(), RunTrackerService.class).setAction(RunTrackerService.ACTION_PAUSE);
        getContext().startService(i);
        call.resolve(RunTrackerService.snapshot(getContext()));
    }

    @PluginMethod
    public void resume(PluginCall call) {
        Intent i = new Intent(getContext(), RunTrackerService.class).setAction(RunTrackerService.ACTION_RESUME);
        getContext().startService(i);
        call.resolve(RunTrackerService.snapshot(getContext()));
    }

    @PluginMethod
    public void stop(PluginCall call) {
        Intent i = new Intent(getContext(), RunTrackerService.class).setAction(RunTrackerService.ACTION_STOP);
        getContext().startService(i);
        call.resolve(RunTrackerService.snapshot(getContext()));
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        call.resolve(RunTrackerService.snapshot(getContext()));
    }

    @PluginMethod
    public void getPath(PluginCall call) {
        JSObject o = new JSObject();
        o.put("path", RunTrackerService.pathString(getContext()));
        call.resolve(o);
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT < 33 || getPermissionState("notifications") == PermissionState.GRANTED) {
            JSObject o = new JSObject();
            o.put("granted", true);
            call.resolve(o);
            return;
        }
        requestPermissionForAlias("notifications", call, "notificationPermissionCallback");
    }

    @PermissionCallback
    private void notificationPermissionCallback(PluginCall call) {
        JSObject o = new JSObject();
        o.put("granted", getPermissionState("notifications") == PermissionState.GRANTED);
        call.resolve(o);
    }
}
