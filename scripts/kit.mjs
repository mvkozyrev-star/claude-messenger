// Build the kit a friend uses to publish their own, separate Claude Messenger:
// the built page with no address of its own, the capability declaration, and
// the setup note. Run after `npm run build`:  node scripts/kit.mjs
import { readFileSync, writeFileSync, mkdirSync, rmSync, readdirSync, copyFileSync } from "node:fs";
import { join } from "node:path";
import { CAPABILITIES } from "../src/platform/manifest.ts";

const out = join("kit-out", "claude-messenger-kit");
rmSync("kit-out", { recursive: true, force: true });
mkdirSync(join(out, "app", "assets"), { recursive: true });

// The page, with its own address blanked: setup writes the new artifact's address there.
let page = readFileSync(join("dist", "index.html"), "utf8");
const tag = /(<script type="application\/json" id="cm-config">)[^<]*(<\/script>)/;
if (!tag.test(page)) throw new Error("dist/index.html has no cm-config tag");
page = page.replace(tag, '$1{"url": ""}$2');
writeFileSync(join(out, "app", "index.html"), page);
const assets = readdirSync(join("dist", "assets"));
for (const f of assets) copyFileSync(join("dist", "assets", f), join(out, "app", "assets", f));

// Capabilities: the app's own, plus the connectors the page may call (optional).
const connectors = JSON.parse(readFileSync("connectors.manifest.json", "utf8"));
const caps = { ...CAPABILITIES, mcp: { servers: connectors.servers } };
writeFileSync(join(out, "capabilities.json"), JSON.stringify(caps, null, 2) + "\n");

const version = /APP_VERSION = (\d+)/.exec(readFileSync(join("src", "app", "store.ts"), "utf8"))?.[1] ?? "?";
const callUrl = /VITE_CALL_URL=(\S+)/.exec(readFileSync(".env.production", "utf8"))?.[1] ?? "";
const note = readFileSync(join("kit", "SETUP.md"), "utf8")
  .replaceAll("{{VERSION}}", version)
  .replaceAll("{{JS}}", assets.filter((f) => f.endsWith(".js")).map((f) => `assets/${f}`).join(", "))
  .replaceAll("{{CALL_URL}}", callUrl);
writeFileSync(join(out, "SETUP.md"), note);

// Nothing of the builder's own may be in the kit.
const banned = [/claude\.ai\/artifact\/[A-Za-z0-9_-]{6,}/, /@(?!example\.)[a-z0-9.-]+\.(com|net|org)\b/i, /\b(team|prj|dpl)_[A-Za-z0-9]{8,}/];
for (const f of ["SETUP.md", "capabilities.json", join("app", "index.html"), ...assets.map((a) => join("app", "assets", a))]) {
  const text = readFileSync(join(out, f), "utf8");
  for (const re of banned) {
    const m = re.exec(text);
    if (m) throw new Error(`kit check: ${f} contains "${m[0]}"`);
  }
}
console.log(`kit: version ${version} written to ${out} (${assets.length} asset file(s))`);
