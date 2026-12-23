import type { ExpoConfig } from "expo/config";

// Android allows http here. The app itself opens only the http sites that the user allowed, one by one.
const test = process.env.MNM_TEST === "1";

const config: ExpoConfig = {
  name: test ? "M&M Test" : "M&M",
  slug: "m-agent",
  version: "0.1.4",
  platforms: ["android"],
  orientation: "default",
  userInterfaceStyle: "automatic",
  icon: "./assets/icon.png",
  android: {
    // Permanent. Changing it makes a different app that cannot update this one.
    package: "com.malwareandmasala.mnm",
    allowBackup: false,
    permissions: ["android.permission.INTERNET"],
    blockedPermissions: ["android.permission.READ_EXTERNAL_STORAGE", "android.permission.WRITE_EXTERNAL_STORAGE", "android.permission.SYSTEM_ALERT_WINDOW", "android.permission.VIBRATE", "android.permission.USE_BIOMETRIC", "android.permission.USE_FINGERPRINT"],
  },
  plugins: ["expo-sqlite", "expo-status-bar", ["expo-secure-store", { configureAndroidBackup: false }], "./plugins/with-no-transfer.js", ...(test ? ["./plugins/with-webview-debug.js"] : []), ["expo-build-properties", { android: { minSdkVersion: 29, usesCleartextTraffic: true } }]],
};
export default config;
