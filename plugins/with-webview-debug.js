const { withAndroidManifest, AndroidConfig } = require("expo/config-plugins");

// Test builds only. Lets Playwright look at the page inside the app through adb.
module.exports = (config) => withAndroidManifest(config, (c) => {
  AndroidConfig.Manifest.addMetaDataItemToMainApplication(AndroidConfig.Manifest.getMainApplicationOrThrow(c.modResults), "mnm.webview.debug", "true");
  return c;
});
