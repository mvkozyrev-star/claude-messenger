// Local dev shim of window.claude.use for localhost. Open two tabs with
// different ?as= names to act as two members:
//   http://localhost:5173/?as=alice&level=owner
//   http://localhost:5173/?as=bob&level=interact
// level: view | interact | admin | owner. Names are made up; ids are u_<name>.
// ?photo=alice,bob gives those people a made-up Claude profile photo (a same-origin blob: URL).

import type { ClaudeRuntime, Peer, PeersChange, Profile, RoomMessage, Unsub, UploadResult } from "../runtime";
import { CAPABILITIES, DB_RULES, allowed, type Level } from "../manifest";
import { SharedStore, ShimDb } from "./memdb";

const PEOPLE = ["alice", "bob", "carol", "dan", "erin"];
const LEVELS: Level[] = ["view", "interact", "admin", "owner"];

const titleCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function colorFor(id: string): string {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 360;
  return `hsl(${h} 55% 45%)`;
}

function avatar(name: string, color: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" rx="32" fill="${color}"/><text x="32" y="41" font-family="sans-serif" font-size="26" fill="#fff" text-anchor="middle">${name.charAt(0).toUpperCase()}</text></svg>`;
  return "data:image/svg+xml," + encodeURIComponent(svg);
}

const photos = new Map<string, string>();
/** A made-up photo for ?photo=: a gradient with a shape, as a PNG blob: URL. */
async function fakePhoto(id: string): Promise<string> {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  const h = colorFor(id).match(/\d+/)?.[0] ?? "200";
  const grad = g.createLinearGradient(0, 0, 256, 256);
  grad.addColorStop(0, `hsl(${h} 70% 60%)`);
  grad.addColorStop(1, `hsl(${(Number(h) + 120) % 360} 70% 35%)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);
  g.fillStyle = "#ffe0bd";
  g.beginPath();
  g.arc(128, 105, 55, 0, Math.PI * 2);
  g.arc(128, 300, 110, 0, Math.PI * 2);
  g.fill();
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/png"));
  return blob ? URL.createObjectURL(blob) : "";
}

function profileOf(id: string, me: string | null): Profile {
  const raw = id.startsWith("u_") ? id.slice(2) : "";
  const name = /^[a-z]+$/.test(raw) ? titleCase(raw) : "";
  const color = colorFor(id);
  return { id, name, avatarUrl: photos.get(id) || avatar(name || "?", color), color, isMe: id === me, guest: false };
}

const ACCEPTED = new Set([
  "image/png", "image/jpeg", "image/gif", "image/webp", "image/avif", "image/svg+xml",
  "video/mp4", "video/webm", "application/pdf",
  "text/csv", "text/markdown", "application/json", "text/plain",
]);

export function createShim(search = location.search): ClaudeRuntime {
  const q = new URLSearchParams(search);
  const name = (q.get("as") ?? "alice").toLowerCase().replace(/[^a-z]/g, "") || "alice";
  const lvlParam = q.get("level") as Level | null;
  const level: Level = lvlParam && LEVELS.includes(lvlParam) ? lvlParam : name === "alice" ? "owner" : "interact";
  const uid = `u_${name}`;
  const rank = LEVELS.indexOf(level);
  const nameless = new Set((q.get("nameless") ?? "").split(",").filter(Boolean).map((n) => `u_${n}`));
  const photoReady = Promise.all(
    (q.get("photo") ?? "").split(",").filter(Boolean).map(async (n) => photos.set(`u_${n}`, await fakePhoto(`u_${n}`))),
  );

  const store = new SharedStore("cm-shim", true);
  const db = new ShimDb(store, { uid, level }, DB_RULES);

  const user = {
    isOwner: async () => level === "owner",
    canEdit: async () => rank >= 2,
    can: async (n: string) => (n === "data.write" ? allowed(DB_RULES, "x/y", "write", uid, level) : n === "assets.write" || n === "files.write" ? rank >= 2 : false),
    id: async () => uid,
    me: async () => {
      await photoReady;
      const p = profileOf(uid, uid);
      return { id: uid, name: p.name, avatarUrl: p.avatarUrl, color: p.color, email: null, isOwner: level === "owner", canEdit: rank >= 2 };
    },
    // ?nameless=bob,carol: people whose profile only they themselves get (like some outside guests).
    profiles: async (ids: readonly string[]) => (await photoReady, Object.fromEntries([...new Set(ids)].filter((id) => id === uid || !nameless.has(id)).map((id) => [id, profileOf(id, uid)]))),
    search: async (s: string) =>
      PEOPLE.filter((p) => p.startsWith(s.toLowerCase())).slice(0, 8).map((p) => profileOf(`u_${p}`, uid)),
  };

  // room: presence and moments over BroadcastChannel; peers expire after 6 s.
  const peerId = crypto.randomUUID().slice(0, 16);
  const chan = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("cm-shim-room") : null;
  let mine: Record<string, unknown> = {};
  const others = new Map<string, { by: string; presence: Record<string, unknown>; seen: number; updatedAt: number }>();
  const topicHandlers = new Map<string, Set<(m: RoomMessage) => void>>();
  const peerHandlers = new Set<(c: PeersChange) => void>();
  let snapshot: readonly Peer[] = [];
  const self = (): Peer => ({ peer: peerId, by: uid, isMe: true, sameTab: true, kind: "viewer", guest: false, presence: Object.freeze({ ...mine }), updatedAt: Date.now() });
  const rebuild = (joined: Peer[] = [], left: Peer[] = [], updated: Peer[] = []) => {
    snapshot = Object.freeze([
      self(),
      ...[...others].map(([p, o]): Peer => ({ peer: p, by: o.by, isMe: o.by === uid, sameTab: false, kind: "viewer", guest: false, presence: Object.freeze(o.presence), updatedAt: o.updatedAt })),
    ]);
    for (const h of peerHandlers) h({ peers: snapshot, joined, left, updated });
  };
  const announce = () => chan?.postMessage({ t: "presence", peer: peerId, by: uid, presence: mine });
  if (chan) {
    chan.onmessage = (e: MessageEvent) => {
      const m = e.data as { t: string; peer: string; by: string; presence?: Record<string, unknown>; topic?: string; data?: unknown; hello?: boolean };
      if (m.t === "presence") {
        const had = others.get(m.peer);
        const changed = !had || JSON.stringify(had.presence) !== JSON.stringify(m.presence);
        others.set(m.peer, { by: m.by, presence: m.presence ?? {}, seen: Date.now(), updatedAt: changed ? Date.now() : had!.updatedAt });
        if (!had) announce();
        if (changed) rebuild();
      } else if (m.t === "leave") {
        if (others.delete(m.peer)) rebuild();
      } else if (m.t === "emit" && m.topic) {
        const msg: RoomMessage = { peer: m.peer, by: m.by, isMe: m.by === uid, sameTab: false, kind: "viewer", guest: false, topic: m.topic, data: m.data };
        topicHandlers.get(m.topic)?.forEach((h) => h(msg));
      }
    };
    setInterval(() => {
      announce();
      const now = Date.now();
      let gone = false;
      for (const [p, o] of others) if (now - o.seen > 6000) (others.delete(p), (gone = true));
      if (gone) rebuild();
    }, 2000);
    addEventListener("pagehide", () => chan.postMessage({ t: "leave", peer: peerId }));
  }
  const TOPIC_LEVEL: Record<string, number> = Object.fromEntries(
    Object.entries(CAPABILITIES.room.topics).map(([t, lv]) => [t, LEVELS.indexOf(lv as Level)]),
  );
  const room = {
    connected: () => !!chan,
    peers: () => snapshot,
    presence: async (patch: Record<string, unknown>) => {
      const next = { ...mine };
      for (const [k, v] of Object.entries(patch)) if (v === null) delete next[k]; else next[k] = v;
      if (JSON.stringify(next).length > 4096) throw { code: "invalid_argument", message: "presence over 4 KiB" };
      mine = next;
      announce();
      rebuild();
    },
    emit: async (topic: string, data?: unknown) => {
      if (rank < (TOPIC_LEVEL[topic] ?? 2)) throw { code: "not_permitted", message: `topic ${topic} is admin-only` };
      chan?.postMessage({ t: "emit", peer: peerId, by: uid, topic, data });
      const msg: RoomMessage = { peer: peerId, by: uid, isMe: true, sameTab: true, kind: "viewer", guest: false, topic, data };
      queueMicrotask(() => topicHandlers.get(topic)?.forEach((h) => h(msg)));
    },
    on: (topic: string, h: (m: RoomMessage) => void): Unsub => {
      const set = topicHandlers.get(topic) ?? new Set();
      set.add(h);
      topicHandlers.set(topic, set);
      return () => set.delete(h);
    },
    onPeers: (h: (c: PeersChange) => void): Unsub => {
      peerHandlers.add(h);
      queueMicrotask(() => {
        rebuild();
        announce();
      });
      return () => peerHandlers.delete(h);
    },
  };

  // assets: kept in this tab's memory only (blob: URLs do not cross tabs).
  const blobs = new Map<string, { url: string; type: string; size: number; at: string }>();
  const assets = {
    upload: async (blob: Blob, o?: { type?: string }): Promise<UploadResult> => {
      const type = o?.type ?? blob.type;
      if (!ACCEPTED.has(type)) throw { code: "unsupported_type", message: `${type || "unknown type"} is not accepted` };
      const cap = type === "image/svg+xml" ? 2 * 1024 * 1024 : 20 * 1024 * 1024;
      if (blob.size > cap) throw { code: "too_large", message: "over the per-file limit" };
      if (blob.size === 0) throw { code: "invalid_request", message: "empty file" };
      const id = crypto.randomUUID().replace(/-/g, "");
      const url = URL.createObjectURL(blob);
      blobs.set(id, { url, type, size: blob.size, at: new Date().toISOString() });
      (globalThis as { __cmShimBlobs?: Map<string, { url: string }> }).__cmShimBlobs = blobs;
      return { id, url, sizeBytes: blob.size, contentType: type };
    },
    list: async () => ({
      assets: [...blobs].map(([id, b]) => ({ id, url: b.url, contentType: b.type, sizeBytes: b.size, createdAt: b.at })),
      usage: { files: blobs.size, bytes: [...blobs.values()].reduce((n, b) => n + b.size, 0), maxFiles: 1000, maxBytes: 1024 ** 3 },
    }),
    delete: async (id: string) => ({ deleted: blobs.delete(id) }),
  };

  const sample = Object.assign(
    async (input: string | { content: string }[]) => {
      const text = typeof input === "string" ? input : input.map((t) => t.content).join("\n");
      return { text: `[local shim, not Claude] ${text.replace(/\s+/g, " ").slice(0, 160)}…`, truncated: false };
    },
    { limits: async () => ({ inputBytes: 262144 }) },
  );

  const downloads = {
    save: async ({ filename, data }: { filename: string; data: string | Blob | ArrayBuffer }) => {
      const blob = data instanceof Blob ? data : new Blob([data]);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = filename;
      a.click();
      return { status: "saved" as const };
    },
  };

  // Connectors: a stand-in that records each call (window.__cmShimMcp) and answers like the real ones; ?mcp=off turns it off.
  const mcpCalls: unknown[] = [];
  (globalThis as { __cmShimMcp?: unknown[] }).__cmShimMcp = mcpCalls;
  const mcp = {
    callTool: async (server: string, tool: string, input?: unknown) => {
      mcpCalls.push({ server, tool, input });
      await new Promise((r) => setTimeout(r, 300));
      if ((input as { summary?: string; subject?: string })?.summary === "fail" || (input as { subject?: string })?.subject === "fail")
        throw { code: "server_not_connected", server, message: "not connected (shim)" };
      const payload =
        tool === "create_event"
          ? { id: "evt1", htmlLink: "https://calendar.google.com/calendar/event?eid=shim" }
          : { id: "m1", threadId: "t1", viewUrl: "https://mail.google.com/mail/u/0/#all/shim" };
      return { payload };
    },
    listTools: async () => ({
      servers: [
        { server: "Google Calendar", authStatus: "connected", tools: [{ name: "create_event", description: "Create an event." }, { name: "list_events", description: "List events.", annotations: { readOnlyHint: true } }, { name: "delete_event", description: "Delete an event.", annotations: { destructiveHint: true } }] },
        { server: "Gmail", authStatus: "connected", tools: [{ name: "send_message", description: "Send an email." }, { name: "search_threads", description: "Search mail.", annotations: { readOnlyHint: true } }] },
      ],
    }),
    describeTool: async (_server: string, tool: string) => ({
      inputSchema:
        tool === "list_events"
          ? { type: "object", properties: { timeMin: { type: "string", description: "Start, ISO time" }, maxResults: { type: "integer" }, calendarIds: { type: "array", items: { type: "string" } } } }
          : tool === "delete_event"
            ? { type: "object", properties: { eventId: { type: "string" }, sendUpdates: { type: "string", enum: ["all", "none"] } }, required: ["eventId"] }
            : tool === "search_threads"
              ? { type: "object", properties: { query: { type: "string" }, pageSize: { type: "integer" } } }
              : { type: "object", properties: { summary: { type: "string" }, description: { type: "string" }, attendees: { type: "array", items: { type: "object" } }, allDay: { type: "boolean" } }, required: ["summary"] },
    }),
  };
  // The installed app's window, for tests (?desktop=app): programs it starts are recorded in window.__cmShimProcs; .exit() ends one.
  const procs: { command: string; args: string[]; killed: boolean; exit(): void }[] = [];
  (globalThis as { __cmShimProcs?: unknown[] }).__cmShimProcs = procs;
  const desktopApp =
    new URLSearchParams(location.search).get("desktop") === "app"
      ? {
          install: { state: async () => "installed", request: async () => "installed" },
          os: { platform: async () => "win32", homedir: async () => "C:\\Users\\test" },
          fs: { exists: async (p: string) => /msedge\.exe$/.test(p) },
          childProcess: {
            exec: async () => ({ stdout: "", stderr: "", code: 0 }),
            spawn(command: string, args: string[] = []) {
              const on: Record<string, ((...a: unknown[]) => void)[]> = {};
              const rec = {
                command,
                args,
                killed: false,
                exit: () => (on.exit ?? []).forEach((f) => f(0, null)),
              };
              procs.push(rec);
              return {
                pid: Promise.resolve(1000 + procs.length),
                on: (ev: string, f: (...a: unknown[]) => void) => void (on[ev] ??= []).push(f),
                kill: async () => {
                  rec.killed = true;
                  rec.exit();
                },
              };
            },
          },
        }
      : null;
  const voice = new URLSearchParams(location.search).get("voice") === "1";
  const dHandlers = { partial: [] as ((e: { text: string }) => void)[], final: [] as ((e: { text: string }) => void)[], state: [] as ((e: { state: string; reason?: string }) => void)[] };
  let dOn = false;
  const on = <T,>(list: T[], h: T) => (list.push(h), () => void list.splice(list.indexOf(h), 1));
  const dictation = {
    async start() {
      dOn = true;
      dHandlers.state.forEach((h) => h({ state: "listening" }));
      setTimeout(() => dOn && dHandlers.partial.forEach((h) => h({ text: "what is two" })), 400);
      setTimeout(() => dOn && dHandlers.final.forEach((h) => h({ text: "What is two plus two?" })), 900);
    },
    async stop() {
      dOn = false;
      dHandlers.state.forEach((h) => h({ state: "idle", reason: "stopped" }));
    },
    active: () => dOn,
    onPartial: (h: (e: { text: string }) => void) => on(dHandlers.partial, h),
    onFinal: (h: (e: { text: string }) => void) => on(dHandlers.final, h),
    onState: (h: (e: { state: string; reason?: string }) => void) => on(dHandlers.state, h),
  };
  const tHandlers: ((e: { state: string; reason?: string }) => void)[] = [];
  const spoken: string[] = [];
  (window as unknown as { __spoken: string[] }).__spoken = spoken;
  const tts = {
    async speak(text: string) {
      spoken.push(text);
      tHandlers.forEach((h) => h({ state: "speaking" }));
      await new Promise((r) => setTimeout(r, 800));
      tHandlers.forEach((h) => h({ state: "idle", reason: "completed" }));
    },
    stop() {
      tHandlers.forEach((h) => h({ state: "idle", reason: "stopped" }));
    },
    onState: (h: (e: { state: string; reason?: string }) => void) => on(tHandlers, h),
  };
  const caps: Record<string, unknown> = { ...(voice ? { dictation, tts } : {}), db, user, room, assets: level === "view" ? null : assets, sample, downloads, desktop: desktopApp, mcp: new URLSearchParams(location.search).get("mcp") === "off" ? null : mcp };
  return { use: async (n: string) => caps[n] ?? null };
}
