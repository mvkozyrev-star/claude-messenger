// Copy the kit's built app into the RoomTalk plugin (plugin/roomtalk/app/).
// Run with:  npm run build:plugin   (readable build -> kit -> this script)
import { readFileSync, writeFileSync, mkdirSync, rmSync, readdirSync, copyFileSync, statSync } from "node:fs";
import { join } from "node:path";

const kit = join("kit-out", "claude-messenger-kit");
const app = join("plugin", "roomtalk", "app");
rmSync(app, { recursive: true, force: true });
mkdirSync(join(app, "assets"), { recursive: true });
copyFileSync(join(kit, "app", "index.html"), join(app, "index.html"));
copyFileSync(join(kit, "capabilities.json"), join(app, "capabilities.json"));
for (const f of readdirSync(join(kit, "app", "assets"))) copyFileSync(join(kit, "app", "assets", f), join(app, "assets", f));

// The directory holds any non-image file of 256 KiB or more for a reviewer.
const LIMIT = 256 * 1024;
const files = ["index.html", "capabilities.json", ...readdirSync(join(app, "assets")).map((f) => join("assets", f))];
for (const f of files) {
  const size = statSync(join(app, f)).size;
  if (size >= LIMIT) throw new Error(`plugin: ${f} is ${size} bytes, over the 256 KiB limit`);
}
// The contract version the capabilities were written for.
const caps = JSON.parse(readFileSync(join(app, "capabilities.json"), "utf8"));
writeFileSync(join(app, "capabilities.json"), JSON.stringify({ contract: "0.2.99", capabilities: caps }, null, 2) + "\n");
console.log(`plugin: ${files.length} file(s) written to ${app}`);
