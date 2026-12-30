import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.bibblesquibble.fieldchecklists',
  appName: 'Field Checklists Pro',
  webDir: 'dist',
  android: {
    backgroundColor: '#0f1f38',
  },
  plugins: {
    CapacitorHttp: {
      enabled: true,
    },
  },
};

export default config;
