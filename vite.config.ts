import { defineConfig } from "vitest/config";
import preact from "@preact/preset-vite";

// Static multi-file site published as one artifact: index.html + hashed JS.
// scripts/postbuild.mjs turns dist/index.html into the page fragment the
// Artifact publisher expects and inlines the CSS.
//
// "npm run build:plugin" (mode "plugin") builds readable, unminified code split
// into files under 256 KiB, for the RoomTalk plugin in plugin/roomtalk/.
const chunk = (id: string): string | undefined => {
  if (id.includes("node_modules")) return "vendor";
  const m = /src\/(app|platform|domain|spike)\/([^/]+?)(\.tsx?)?$/.exec(id);
  if (!m) return undefined;
  if (m[2] === "App") return "app-ui";
  if (m[1] === "spike") return "spike";
  if (m[1] === "platform") return "platform";
  return ["call", "connectors", "files", "AdminPanel", "admin", "ringtone"].includes(m[2] ?? "") ? "app-features" : "app-core";
};

export default defineConfig(({ mode }) => ({
  base: "./",
  plugins: [preact()],
  build: {
    outDir: "dist",
    assetsDir: "assets",
    cssCodeSplit: false,
    modulePreload: { polyfill: false },
    target: "es2022",
    ...(mode === "plugin" ? { minify: false, rollupOptions: { output: { manualChunks: chunk } } } : {}),
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
  },
}));
