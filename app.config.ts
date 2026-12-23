import type { ExpoConfig } from "expo/config";

// Test builds talk to the demo portal on the computer. Store builds never allow plain HTTP.
const demo = process.env.MNM_DEMO === "1";

const config: ExpoConfig = {
  name: demo ? "M&M Test" : "M&M",
  slug: "m-agent",
  version: "0.1.0",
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
  plugins: ["expo-sqlite", "expo-status-bar", ["expo-secure-store", { configureAndroidBackup: false }], "./plugins/with-no-transfer.js", ...(demo ? ["./plugins/with-webview-debug.js"] : []), ["expo-build-properties", { android: { minSdkVersion: 29, usesCleartextTraffic: demo } }]],
  extra: { demoOrigin: demo ? "http://127.0.0.1:4173" : null },
};
export default config;
