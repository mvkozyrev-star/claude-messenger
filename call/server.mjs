// Local test server for the call page: static files only. The page needs no
// server of its own; any static host over HTTPS will do. Browsers allow the
// camera and microphone only over https or on localhost.
//
// Run: node call/server.mjs  [PORT=5300]

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const DIR = fileURLToPath(new URL(".", import.meta.url));
const PORT = Number(process.env.PORT || 5300);
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png",
};
const STATIC = new Set(["index.html", "call.js", "extras.js", "phone.js", "relays.js", "tabhint.js", "call.css", "share.html", "manifest.webmanifest", "sw.js", "icon-192.png", "icon-512.png"]);

const server = createServer(async (req, res) => {
  const path = new URL(req.url, "http://x").pathname.replace(/^\/+/, "");
  const file = path === "" ? "index.html" : path;
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  if (!STATIC.has(file)) return void res.writeHead(404).end("not found");
  try {
    const body = await readFile(join(DIR, file));
    res.writeHead(200, { "Content-Type": TYPES[extname(file)], "Cache-Control": "no-cache" });
    res.end(body);
  } catch {
    res.writeHead(404).end("not found");
  }
});

server.listen(PORT, () => console.log(`call page on http://localhost:${PORT}`));
