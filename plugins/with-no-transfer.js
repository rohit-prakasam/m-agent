const { withAndroidManifest, withDangerousMod, AndroidConfig } = require("expo/config-plugins");
const { mkdirSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");

// Android 12 and later can copy app data to a new phone even if allowBackup is false.
const AREAS = ["root", "file", "database", "sharedpref", "external", "device_root", "device_file", "device_database", "device_sharedpref"];
const none = (tag) => `  <${tag}>\n${AREAS.map((a) => `    <exclude domain="${a}" path="."/>\n`).join("")}  </${tag}>\n`;

module.exports = (config) => {
  config = withDangerousMod(config, ["android", (c) => {
    const dir = join(c.modRequest.platformProjectRoot, "app/src/main/res/xml");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "no_transfer.xml"), `<?xml version="1.0" encoding="utf-8"?>\n<data-extraction-rules>\n${none("cloud-backup")}${none("device-transfer")}</data-extraction-rules>\n`);
    return c;
  }]);
  return withAndroidManifest(config, (c) => {
    AndroidConfig.Manifest.getMainApplicationOrThrow(c.modResults).$["android:dataExtractionRules"] = "@xml/no_transfer";
    return c;
  });
};
