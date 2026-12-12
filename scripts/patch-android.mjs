import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const androidDir = path.join(root, "android");

if (!fs.existsSync(androidDir)) {
  console.log("[patch-android] android/ folder not found. Run npm run android:add first.");
  process.exit(0);
}

// 1. Copy root icon.png to Android mipmap launcher folders
const rootIcon = path.join(root, "icon.png");
const resDir = path.join(androidDir, "app", "src", "main", "res");
if (fs.existsSync(rootIcon) && fs.existsSync(resDir)) {
  const mipmaps = [
    "mipmap-mdpi",
    "mipmap-hdpi",
    "mipmap-xhdpi",
    "mipmap-xxhdpi",
    "mipmap-xxxhdpi"
  ];
  for (const folder of mipmaps) {
    const targetDir = path.join(resDir, folder);
    if (fs.existsSync(targetDir)) {
      fs.copyFileSync(rootIcon, path.join(targetDir, "ic_launcher.png"));
      fs.copyFileSync(rootIcon, path.join(targetDir, "ic_launcher_round.png"));
      fs.copyFileSync(rootIcon, path.join(targetDir, "ic_launcher_foreground.png"));
    }
  }
  console.log("[patch-android] Updated launcher icons from icon.png.");
}

// 2. Patch AndroidManifest.xml safely (idempotent)
const manifestPath = path.join(androidDir, "app", "src", "main", "AndroidManifest.xml");
if (fs.existsSync(manifestPath)) {
  let manifest = fs.readFileSync(manifestPath, "utf8");

  // Add READ_EXTERNAL_STORAGE if missing
  if (!manifest.includes("android.permission.READ_EXTERNAL_STORAGE")) {
    manifest = manifest.replace(
      "<application",
      `<uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" />\n    <application`
    );
  }

  // Add VIEW intent filter for PDF, DOC, DOCX, XLS, XLSX, CSV
  const intentMarker = "<!-- NORTHERN_LIGHTS_VIEW_INTENTS -->";
  if (!manifest.includes(intentMarker)) {
    const viewIntentBlock = `
            ${intentMarker}
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="content" />
                <data android:scheme="file" />
                <data android:mimeType="application/pdf" />
                <data android:mimeType="application/msword" />
                <data android:mimeType="application/vnd.openxmlformats-officedocument.wordprocessingml.document" />
                <data android:mimeType="application/vnd.ms-excel" />
                <data android:mimeType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" />
                <data android:mimeType="text/csv" />
            </intent-filter>`;

    manifest = manifest.replace("</activity>", `${viewIntentBlock}\n        </activity>`);
  }

  fs.writeFileSync(manifestPath, manifest, "utf8");
  console.log("[patch-android] AndroidManifest.xml patched safely.");
}
