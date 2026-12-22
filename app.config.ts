import type { ExpoConfig } from "expo/config";

// Test builds talk to the demo portal on the computer. Store builds never allow plain HTTP.
const demo = process.env.AEGIS_DEMO === "1";

const config: ExpoConfig = {
  name: demo ? "Aegis Test" : "Aegis Assistant",
  slug: "m-agent",
  version: "0.1.0",
  platforms: ["android"],
  orientation: "default",
  userInterfaceStyle: "automatic",
  icon: "./assets/icon.png",
  android: {
    // Development ID. The permanent ID is chosen after the product name check.
    package: "dev.bagent.aegis",
    allowBackup: false,
    permissions: ["android.permission.INTERNET"],
    blockedPermissions: ["android.permission.READ_EXTERNAL_STORAGE", "android.permission.WRITE_EXTERNAL_STORAGE", "android.permission.SYSTEM_ALERT_WINDOW", "android.permission.VIBRATE", "android.permission.USE_BIOMETRIC", "android.permission.USE_FINGERPRINT"],
  },
  plugins: ["expo-sqlite", "expo-status-bar", ["expo-secure-store", { configureAndroidBackup: true }], ["expo-build-properties", { android: { minSdkVersion: 29, usesCleartextTraffic: demo } }]],
  extra: { demoOrigin: demo ? "http://127.0.0.1:4173" : null },
};
export default config;
