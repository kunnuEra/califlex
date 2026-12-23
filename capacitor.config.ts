import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.califlex.app',
  appName: 'CaliFlex',
  webDir: 'dist',
  backgroundColor: '#070707',
  server: {
    androidScheme: 'https',
  },
  android: {
    allowMixedContent: false,
    backgroundColor: '#070707',
  },
};

export default config;
