/*
 * Draws the home-screen icons of ENMO OS from the brand mark (apps/web/src/app/icon.svg): the O in
 * white on the hero green. Also the iPhone app's (apps/mobile): its App Store icon and its launch
 * screen, light and dark. Run it again only if the mark changes:
 *
 *   node scripts/app-icons.mjs
 */
import { readFile, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

const root = path.join(import.meta.dirname, "..");
const sharp = createRequire(path.join(root, "apps/api/package.json"))("sharp");
const app = path.join(root, "apps/web/src/app");
const icons = path.join(root, "apps/web/public/icons");
const assets = path.join(root, "apps/mobile/ios/App/App/Assets.xcassets");

const source = await readFile(path.join(app, "icon.svg"), "utf8");
const paths = [...source.matchAll(/<path\b[^>]*\bd="([^"]+)"/g)].map((match) => match[1]);
if (paths.length !== 2)
  throw new Error(`icon.svg: expected the O and its notch, got ${paths.length}`);
const [mark, notch] = paths;

/** `scale` is the mark's share of the side; `radius` rounds the corners (0: full bleed). */
function art({ scale, radius }) {
  const side = 1024;
  const size = side * scale;
  const ratio = size / 663;
  const x = (side - 659 * ratio) / 2;
  const y = (side - 663 * ratio) / 2;
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${side} ${side}" width="${side}" height="${side}">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0b2a1b"/><stop offset=".55" stop-color="#114a2e"/><stop offset="1" stop-color="#1a7044"/></linearGradient></defs>
<rect width="${side}" height="${side}" rx="${radius}" fill="url(#g)"/>
<g transform="translate(${x} ${y}) scale(${ratio})"><path d="${mark}" fill="#fff"/><path d="${notch}" fill="#51D07D"/></g></svg>`);
}

async function draw(file, pixels, options) {
  await sharp(art(options)).resize(pixels, pixels).png({ compressionLevel: 9 }).toFile(file);
  console.log(path.relative(root, file));
}

await mkdir(icons, { recursive: true });
// iOS rounds the corners itself and turns transparency black, so this one is full bleed.
await draw(path.join(app, "apple-icon.png"), 180, { scale: 0.56, radius: 0 });
await draw(path.join(icons, "icon-192.png"), 192, { scale: 0.58, radius: 230 });
await draw(path.join(icons, "icon-512.png"), 512, { scale: 0.58, radius: 230 });
// Android cuts its own shape: the mark stays inside the middle 80%.
await draw(path.join(icons, "icon-maskable-512.png"), 512, { scale: 0.5, radius: 0 });

// The iPhone app's icon: full bleed like the apple-icon, and opaque (App Store Connect refuses an
// icon with an alpha channel).
await sharp(art({ scale: 0.56, radius: 0 }))
  .flatten({ background: "#0b2a1b" })
  .png({ compressionLevel: 9 })
  .toFile(path.join(assets, "AppIcon.appiconset/AppIcon-512@2x.png"));
console.log("apps/mobile …/AppIcon.appiconset/AppIcon-512@2x.png");

/** The launch screen: the mark alone on the app's own background, so the app opens without a flash. */
async function splash(file, { background, ink }) {
  const side = 2732;
  const ratio = (side * 0.14) / 663;
  const x = (side - 659 * ratio) / 2;
  const y = (side - 663 * ratio) / 2;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${side} ${side}" width="${side}" height="${side}">
<rect width="${side}" height="${side}" fill="${background}"/>
<g transform="translate(${x} ${y}) scale(${ratio})"><path d="${mark}" fill="${ink}"/><path d="${notch}" fill="#51D07D"/></g></svg>`;
  await sharp(Buffer.from(svg))
    .flatten({ background })
    .png({ compressionLevel: 9 })
    .toFile(path.join(assets, "Splash.imageset", file));
  console.log(`apps/mobile …/Splash.imageset/${file}`);
}
// The web app's own background and ink (--color-void, --color-paper in apps/web/src/app/globals.css),
// so the launch screen hands over to its first screen without a change of colour.
await splash("splash.png", { background: "#f3f6f4", ink: "#14201a" });
await splash("splash-dark.png", { background: "#0f1512", ink: "#eef4f0" });
