// Turn Vite's dist/index.html into the page fragment the Artifact publisher
// wraps in its own skeleton: head content first (title, metas, fonts,
// manifest), the built CSS inlined as <style>, then the body. The hashed JS
// stays a separate published file under assets/. Writes dist/publish.json
// listing the files to publish.
import { readFileSync, writeFileSync, readdirSync, unlinkSync } from "node:fs";
import { join } from "node:path";

const dist = "dist";
const html = readFileSync(join(dist, "index.html"), "utf8");
const head = /<head>([\s\S]*?)<\/head>/i.exec(html)?.[1] ?? "";
const body = /<body>([\s\S]*?)<\/body>/i.exec(html)?.[1] ?? "";

let headOut = head
  .replace(/<meta charset[^>]*>\s*/i, "")
  .replace(/<meta name="viewport"[^>]*>\s*/i, "");

// Inline the built stylesheet(s).
headOut = headOut.replace(/<link rel="stylesheet"[^>]*href="\.\/(assets\/[^"]+\.css)"[^>]*>/g, (_m, href) => {
  const css = readFileSync(join(dist, href), "utf8");
  unlinkSync(join(dist, href));
  return `<style>\n${css}\n</style>`;
});

// Move module scripts to the end of the body and drop crossorigin.
const scripts = [];
headOut = headOut.replace(/<script type="module"[^>]*><\/script>\s*/g, (m) => {
  scripts.push(m.replace(/\s+crossorigin/, "").trim());
  return "";
});

// Title first so it falls inside the first 8 KB.
const title = /<title>[\s\S]*?<\/title>/i.exec(headOut)?.[0] ?? "<title>Claude Messenger</title>";
headOut = headOut.replace(title, "");
const out = [title, headOut.trim(), body.trim(), ...scripts].join("\n") + "\n";
writeFileSync(join(dist, "index.html"), out);

const files = readdirSync(join(dist, "assets")).map((f) => `assets/${f}`);
writeFileSync(join(dist, "publish.json"), JSON.stringify({ page: "dist/index.html", files }, null, 2));
console.log(`postbuild: page fragment written; ${files.length} asset file(s):`, files.join(", "));
