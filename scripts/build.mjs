import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

const root = process.cwd();
const wwwDir = path.join(root, "www");
const vendorDir = path.join(wwwDir, "js", "vendor");
const cssDir = path.join(wwwDir, "css");

fs.mkdirSync(vendorDir, { recursive: true });
fs.mkdirSync(cssDir, { recursive: true });

// 1. Copy vendored offline libraries
const copies = [
  ["node_modules/pdfjs-dist/build/pdf.min.mjs", "pdf.min.mjs"],
  ["node_modules/pdfjs-dist/build/pdf.worker.min.mjs", "pdf.worker.min.mjs"],
  ["node_modules/mammoth/mammoth.browser.min.js", "mammoth.browser.min.js"],
  ["node_modules/xlsx/dist/xlsx.full.min.js", "xlsx.full.min.js"]
];

for (const [srcRel, destName] of copies) {
  const src = path.join(root, srcRel);
  const dest = path.join(vendorDir, destName);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, dest);
  } else {
    console.warn(`[build] Warning: missing vendor file ${srcRel}. Run npm install first.`);
  }
}

// 2. Copy root icon.png into www/icon.png if provided by user
const rootIcon = path.join(root, "icon.png");
const wwwIcon = path.join(wwwDir, "icon.png");
if (fs.existsSync(rootIcon)) {
  fs.copyFileSync(rootIcon, wwwIcon);
  console.log("[build] Copied icon.png -> www/icon.png");
} else if (!fs.existsSync(wwwIcon)) {
  // Create a 1x1 transparent placeholder so img tags never 404 before icon.png is placed
  const fallbackPng = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
    "base64"
  );
  fs.writeFileSync(wwwIcon, fallbackPng);
  console.log("[build] Created placeholder www/icon.png (drop your icon.png in root and re-sync)");
}

// 3. Compile Tailwind CSS locally (no CDN)
console.log("[build] Compiling Tailwind CSS...");
execSync("npx tailwindcss -i ./src/input.css -o ./www/css/app.css --minify", {
  stdio: "inherit"
});

console.log("[build] Complete.");
