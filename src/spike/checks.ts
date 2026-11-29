// M0 spike checks (SPEC section 12). Each returns pass/fail with evidence a
// person can paste into SPIKES.md. Nothing here stores names or emails.

import type { Platform } from "../platform/platform";
import type { DbError } from "../platform/runtime";
import { DB_RULES, allowed, type Level } from "../platform/manifest";
import { bucketId, bucketPath, emptyBucket, isoWeek } from "../domain/buckets";
import { ulid } from "../domain/ids";
import { b64, generateIdentity, open, seal, unb64, type KeyPairJwk, type Sealed } from "../domain/dmcrypto";

export type Status = "idle" | "running" | "pass" | "fail" | "partial" | "manual";

export interface Result {
  status: Status;
  evidence: string;
  at: number;
}

export interface Ctx {
  p: Platform;
  uid: string;
  level: Level;
  /** Persist extra fields into this viewer's spike result doc. */
  remember(patch: Record<string, unknown>): void;
}

export interface Check {
  id: string;
  title: string;
  what: string;
  /** What only a second account can show. */
  second?: string;
  run?: (c: Ctx) => Promise<Omit<Result, "at">>;
}

const code = (e: unknown) => (e as DbError)?.code ?? String(e);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function tryWrite(c: Ctx, path: string, body: Record<string, unknown>): Promise<string> {
  const db = c.p.caps.db!;
  try {
    await db.doc(path).set(body);
    return "ok";
  } catch (e) {
    return code(e);
  }
}

export const OTHER_UID = "u_spike_nobody";

export const CHECKS: Check[] = [
  {
    id: "identity",
    title: "Identity",
    what: "user.me() gives an id; names resolve through profiles(); can('data.write'), canEdit(), isOwner() answer.",
    async run(c) {
      const u = c.p.caps.user;
      if (!u) return { status: "fail", evidence: "claude.use('user') resolved null" };
      const [me, can, edit, owner] = await Promise.all([u.me(), u.can("data.write"), u.canEdit(), u.isOwner()]);
      const prof = me.id ? (await u.profiles([me.id]))[me.id] : undefined;
      const ev = [
        `id: ${me.id ? "present" : "null"}`,
        `own name resolves: ${prof?.name ? "yes" : "no"}`,
        `can("data.write") = ${String(can)}`,
        `canEdit() = ${edit}`,
        `isOwner() = ${owner}`,
        `level used for expectations: ${c.level}`,
      ].join("\n");
      return { status: me.id ? "pass" : "fail", evidence: ev };
    },
  },
  {
    id: "own-bucket",
    title: "Write and read my own message bucket",
    what: "set() of msg/<me>/b/spike~<week> with a 4,000-character message, read back, and time until the store confirms it.",
    async run(c) {
      const db = c.p.caps.db;
      if (!db) return { status: "fail", evidence: "claude.use('db') resolved null" };
      const wk = isoWeek();
      const id = bucketId("spike", wk);
      const path = bucketPath(c.uid, id);
      const b = emptyBucket("spike", wk);
      const mid = ulid();
      b.msgs[mid] = { t: Date.now(), text: "x".repeat(3991) + " M0 spike", ment: [], files: [], links: [], enc: null, ed: null, hist: [], del: false };
      const t0 = performance.now();
      let confirmedMs = -1;
      const done = new Promise<void>((resolve) => {
        const un = db.doc(path).onSnapshot((s) => {
          const body = s.data() as { msgs?: Record<string, unknown> } | undefined;
          if (body?.msgs?.[mid] && !s.metadata.hasPendingWrites && !s.metadata.fromCache) {
            confirmedMs = Math.round(performance.now() - t0);
            un();
            resolve();
          }
        });
        setTimeout(() => {
          un();
          resolve();
        }, 40000);
      });
      try {
        await c.p.store.writeBucket(c.uid, id, b);
      } catch (e) {
        return { status: "fail", evidence: `set rejected: ${code(e)}` };
      }
      const writeMs = Math.round(performance.now() - t0);
      await done;
      const back = await db.doc(path).get();
      const ok = (back.data() as { msgs?: Record<string, { text: string }> } | undefined)?.msgs?.[mid]?.text.length === 4000;
      return {
        status: ok && confirmedMs >= 0 ? "pass" : "fail",
        evidence: `set resolved after ${writeMs} ms\nconfirmed snapshot after ${confirmedMs < 0 ? "none within 40 s" : confirmedMs + " ms"}\nread back 4,000-char text: ${ok ? "yes" : "no"}\npath: msg/<me>/b/${id}`,
      };
    },
  },
  {
    id: "foreign-write",
    title: "Write into someone else's message bucket",
    what: "set() of msg/u_spike_nobody/b/… must be refused for a Contributor and allowed for an Editor or the owner (admin moderation).",
    second: "Run this as a Contributor: it must show the write refused.",
    async run(c) {
      if (!c.p.caps.db) return { status: "fail", evidence: "db null" };
      const path = bucketPath(OTHER_UID, bucketId("spike", isoWeek()));
      const got = await tryWrite(c, path, { ch: "spike", wk: isoWeek(), v: 1, msgs: {}, rx: {} });
      const expectOk = allowed(DB_RULES, path, "write", c.uid, c.level);
      if (got === "ok") await c.p.caps.db.doc(path).delete().catch(() => {});
      const match = (got === "ok") === expectOk;
      return {
        status: match ? "pass" : "fail",
        evidence: `as ${c.level}: expected ${expectOk ? "allowed" : "refused"}, observed ${got === "ok" ? "allowed (then deleted)" : "refused: " + got}`,
      };
    },
  },
  {
    id: "self-coverage",
    title: "Own-subtree rules on every path the app uses",
    what: "Writes under members/, keys/, dms/, spike/ and data/users/ succeed for the viewer's own id; channels/ and ws/ only for admins; the members collection lists my doc.",
    second: "Run as a Contributor: channels/ and ws/ must be refused, the own-subtree paths allowed.",
    async run(c) {
      const db = c.p.caps.db;
      if (!db) return { status: "fail", evidence: "db null" };
      const now = Date.now();
      const paths: [string, Record<string, unknown>, boolean][] = [
        [`members/${c.uid}`, { joinedAt: now, lastSeenAt: now, spike: true }, false],
        [`members/${c.uid}/p/profile`, { joinedAt: now, lastSeenAt: now, notify: { default: "mentions", perCh: {} } }, false],
        [`keys/${c.uid}/k/spike`, { alg: "ECDH-P256", spike: true, createdAt: now }, true],
        [`dms/${c.uid}/d/dm_spike`, { members: [c.uid], createdBy: c.uid, createdAt: now }, true],
        [`data/users/${c.uid}/state`, { lastRead: {}, drafts: {} }, false],
        [`channels/c_spike`, { name: "spike", createdBy: c.uid, createdAt: now, kind: "public" }, true],
        [`ws/spike`, { name: "spike", createdAt: now }, true],
      ];
      const lines: string[] = [];
      let allMatch = true;
      for (const [path, body, cleanup] of paths) {
        const got = await tryWrite(c, path, body);
        const exp = allowed(DB_RULES, path, "write", c.uid, c.level);
        const match = (got === "ok") === exp;
        allMatch &&= match;
        lines.push(`${match ? "✓" : "✗"} ${path.replace(c.uid, "<me>")}: expected ${exp ? "allowed" : "refused"}, got ${got === "ok" ? "allowed" : got}`);
        if (got === "ok" && cleanup) await db.doc(path).delete().catch(() => {});
      }
      const list = await db.collection("members").get().catch((e) => e as DbError);
      if ("docs" in list) {
        const listed = list.docs.some((d) => d.id === c.uid);
        lines.push(`${listed ? "✓" : "✗"} collection("members") lists my doc (${list.size} members listed)`);
        allMatch &&= listed;
      } else {
        lines.push(`✗ collection("members").get() rejected: ${list.code}`);
        allMatch = false;
      }
      return { status: allMatch ? "pass" : "fail", evidence: lines.join("\n") };
    },
  },
  {
    id: "room",
    title: "Presence and the ping topic",
    what: "room.presence() sets my state, onPeers lists me, and an emit on the 'ping' topic (opened to Contributors) echoes back.",
    second: "Both accounts open the page: each must see the other in 'People here now', and typing must show on the other side within 2 s.",
    async run(c) {
      const room = c.p.caps.room;
      if (!room) return { status: "fail", evidence: "claude.use('room') resolved null" };
      let peers = 0;
      const unP = room.onPeers((ch) => (peers = ch.peers.length));
      await room.presence({ status: "online", ch: "spike", typingIn: null, ts: Date.now() });
      const t0 = performance.now();
      let echoMs = -1;
      let emitErr = "";
      const unT = room.on("ping", (m) => {
        if (m.sameTab && echoMs < 0) echoMs = Math.round(performance.now() - t0);
      });
      await room.emit("ping", { target: "*", at: Date.now() }).catch((e) => (emitErr = code(e)));
      await sleep(3000);
      unT();
      unP();
      const ok = room.connected() && echoMs >= 0 && peers >= 1;
      return {
        status: ok ? "pass" : "fail",
        evidence: `connected: ${room.connected()}\npeers seen: ${peers} (me included)\nping emit: ${emitErr || "ok"}; echo after ${echoMs < 0 ? "none in 3 s" : echoMs + " ms"}`,
      };
    },
  },
  {
    id: "assets",
    title: "Upload files",
    what: "assets.upload() of a small PNG and a text file, then fetch each back from /_blob/<id>. Type and size guards refuse .docx and files over 20 MiB before upload.",
    second: "A Contributor runs this (Contributor uploads need {assets:{upload:'interact'}}), then the other account must see the files under 'Files from others'.",
    async run(c) {
      const f = c.p.files;
      if (!f) return { status: "fail", evidence: "claude.use('assets') resolved null for this viewer" };
      const lines: string[] = [];
      const ids: string[] = [];
      const png = await tinyPng();
      for (const [blob, type, label] of [
        [png, "image/png", "PNG"],
        [new Blob(["RoomTalk M0 spike text file\n"], { type: "text/plain" }), "text/plain", "text"],
      ] as [Blob, string, string][]) {
        try {
          const r = await f.upload(blob, type);
          ids.push(r.id);
          const back = await fetch(f.url(r.id)).then((x) => x.blob()).catch(() => null);
          lines.push(`✓ ${label}: id ${r.id.length} chars, ${r.size} bytes, ${r.type}; fetched back ${back ? back.size + " bytes" : "FAILED"}`);
        } catch (e) {
          lines.push(`✗ ${label}: ${code(e)} ${(e as { message?: string }).message ?? ""}`);
        }
      }
      const guards = [guardFile("report.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", 1000), guardFile("big.pdf", "application/pdf", 21 * 1024 * 1024), guardFile("ok.pdf", "application/pdf", 19 * 1024 * 1024)];
      lines.push(`guards: .docx -> ${guards[0] ?? "allowed"}; 21 MiB pdf -> ${guards[1] ?? "allowed"}; 19 MiB pdf -> ${guards[2] ?? "allowed"}`);
      c.remember({ assets: ids });
      const ok = ids.length === 2 && guards[0] !== null && guards[1] !== null && guards[2] === null && !lines.some((l) => l.includes("FAILED"));
      return { status: ok ? "pass" : "fail", evidence: lines.join("\n") };
    },
  },
  {
    id: "crypto",
    title: "DM encryption in the frame",
    what: "WebCrypto ECDH P-256 + HKDF + AES-KW + AES-GCM round trip; keys stored at keys/<me>/k/pub and data/users/<me>/keys; a sealed test DM for every member with a key.",
    second: "After both accounts run this, each must show 'decrypted' for the other's test DM in 'Encrypted test DMs'.",
    async run(c) {
      const db = c.p.caps.db;
      if (!globalThis.crypto?.subtle) return { status: "fail", evidence: "crypto.subtle missing" };
      const lines: string[] = [];
      const a = await generateIdentity();
      const b = await generateIdentity();
      const s = await seal({ text: "hello" }, { u_a: a.pub, u_b: b.pub });
      const ra = await open<{ text: string }>(s, "u_a", a.priv);
      const rb = await open<{ text: string }>(s, "u_b", b.priv);
      lines.push(`round trip for 2 recipients: ${ra.text === "hello" && rb.text === "hello" ? "ok" : "MISMATCH"}`);
      const ctBytes = unb64(s.ct);
      ctBytes[0] = ctBytes[0]! ^ 1;
      const tampered: Sealed = { ...s, ct: b64(ctBytes) };
      const tamperRejected = await open(tampered, "u_a", a.priv).then(() => false, () => true);
      lines.push(`tampered ciphertext rejected: ${tamperRejected}`);
      if (!db) return { status: "fail", evidence: lines.concat("db null: keys not stored").join("\n") };
      const mine = await ensureKeys(c);
      lines.push(`my key pair: ${mine.created ? "created and stored" : "loaded from data/users/<me>/keys"}`);
      const keys = await db.collection("keys").get();
      const recipients: Record<string, JsonWebKey> = { [c.uid]: mine.kp.pub };
      for (const d of keys.docs) {
        if (d.id === c.uid) continue;
        const pub = await db.doc(`keys/${d.id}/k/pub`).get();
        const jwk = (pub.data() as { jwk?: JsonWebKey } | undefined)?.jwk;
        if (jwk) recipients[d.id] = jwk;
      }
      const dm = await seal({ text: `M0 test DM sealed at ${new Date().toISOString()}` }, recipients);
      const self = await open<{ text: string }>(dm, c.uid, mine.kp.priv);
      lines.push(`test DM sealed for ${Object.keys(recipients).length} member(s); I can open it: ${self.text.startsWith("M0") ? "yes" : "no"}`);
      c.remember({ dmTest: dm });
      const ok = ra.text === "hello" && rb.text === "hello" && tamperRejected && self.text.startsWith("M0");
      return { status: ok ? "pass" : "fail", evidence: lines.join("\n") };
    },
  },
  {
    id: "desktop",
    title: "Desktop app notifications and badge",
    what: "desktop.install.state(); in the installed app, a system notification, a Dock/taskbar badge and a tray item.",
    second: "Install from the Claude desktop app, minimise it, and have the other account post a ping: a notification must appear.",
    async run(c) {
      const d = c.p.caps.desktop;
      if (!d) return { status: "manual", evidence: "claude.use('desktop') resolved null: open this page in the Claude desktop app to test" };
      const state = await d.install.state();
      const members = Object.keys(d).sort().join(", ");
      if (!d.notification) {
        const where =
          state === "installed"
            ? "The app is installed, but this view is not its own window (only `install` is offered outside it). Open RoomTalk from its taskbar or Start menu icon and run this check there."
            : "Install the app (button above) and run this check inside its own window.";
        return { status: "manual", evidence: `install.state() = ${state}\nmembers here: ${members}\n${where}` };
      }
      const lines = [`install.state() = ${state}`, `members here: ${members}`];
      if (d.permissions) {
        await d.permissions.state("notifications").then((s) => lines.push(`notifications permission before: ${s}`), (e: unknown) => lines.push(`permissions.state: ${code(e)}`));
      }
      await d.notification.show({ body: "RoomTalk M0: test notification" }).then(() => lines.push("notification: shown"), (e) => lines.push(`notification: ${code(e)}`));
      await d.app?.dock.setBadge("3").then((r) => lines.push(`dock badge: ${r}`), (e) => lines.push(`dock badge: ${code(e)}`));
      await d.tray?.set({ icon: trayIcon(), title: "3", toolTip: "3 unread (M0 test)", iconIsTemplate: false }).then((r) => lines.push(`tray: ${r}`), (e) => lines.push(`tray: ${code(e)}`));
      return { status: lines.some((l) => l.includes("notification: shown")) ? "pass" : "fail", evidence: lines.join("\n") };
    },
  },
  {
    id: "sample",
    title: "Ask Claude (sample)",
    what: "A two-sentence summary through sample(), on the viewer's own usage. The first call asks for consent.",
    async run(c) {
      if (!c.p.ai) return { status: "fail", evidence: "claude.use('sample') resolved null" };
      const t0 = performance.now();
      try {
        const s = await c.p.ai.summarize(
          "The night shift logged three alarms on the lift station: a high wet-well level at 01:40 that cleared after the lag pump started, a comms loss to the remote unit for six minutes, and a false float switch alarm traced to a sticky float. Day shift will replace the float and check the radio.",
        );
        return { status: s ? "pass" : "fail", evidence: `${Math.round(performance.now() - t0)} ms\n${s}` };
      } catch (e) {
        return { status: "fail", evidence: `rejected: ${code(e)} ${(e as { message?: string }).message ?? ""}` };
      }
    },
  },
  {
    id: "downloads",
    title: "Save a file (downloads)",
    what: "downloads.save() of a small JSON file; the viewer confirms the save.",
    async run(c) {
      const d = c.p.caps.downloads;
      if (!d) return { status: "fail", evidence: "claude.use('downloads') resolved null" };
      try {
        const r = await d.save({ filename: "claude-messenger-m0.json", data: JSON.stringify({ spike: "downloads", at: new Date().toISOString() }, null, 2) });
        return { status: "pass", evidence: `status: ${r.status}` };
      } catch (e) {
        return { status: "fail", evidence: `rejected: ${code(e)}` };
      }
    },
  },
  {
    id: "csp",
    title: "Frame blocks outside network",
    what: "A fetch to another host fails (the page's content security policy). Nothing is sent: the request is refused before it leaves.",
    async run() {
      // On localhost there is no artifact CSP, so the request would really go out: skip it there.
      if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) {
        return { status: "manual", evidence: "skipped on localhost: no artifact frame here, and the test must not send a real request" };
      }
      const r = await fetch("https://example.com/", { mode: "no-cors" }).then(() => "reached", (e) => `blocked (${(e as Error).name})`);
      return { status: r === "reached" ? "fail" : "pass", evidence: `fetch https://example.com/ -> ${r}` };
    },
  },
];

/** Client-side file guard (SPEC 6.8). Returns an error message or null. */
export function guardFile(name: string, type: string, size: number): string | null {
  if (/\.(docx?|xlsx?|pptx?)$/i.test(name) || type.includes("officedocument") || type.includes("msword") || type.includes("ms-excel")) {
    return "Office files can't be uploaded here; share a link or a PDF";
  }
  const cap = type === "image/svg+xml" ? 2 * 1024 * 1024 : 20 * 1024 * 1024;
  if (size > cap) return `Files over ${cap / 1024 / 1024} MiB can't be uploaded`;
  return null;
}

export async function ensureKeys(c: Ctx): Promise<{ kp: KeyPairJwk; created: boolean }> {
  const db = c.p.caps.db!;
  const privDoc = db.doc(`data/users/${c.uid}/keys`);
  const got = await privDoc.get();
  const stored = got.data() as { privJwk?: JsonWebKey; pubJwk?: JsonWebKey } | undefined;
  if (stored?.privJwk && stored.pubJwk) return { kp: { priv: stored.privJwk, pub: stored.pubJwk }, created: false };
  const kp = await generateIdentity();
  await privDoc.set({ privJwk: kp.priv, pubJwk: kp.pub, createdAt: Date.now() });
  await db.doc(`keys/${c.uid}`).set({ hasKey: true, createdAt: Date.now() });
  await db.doc(`keys/${c.uid}/k/pub`).set({ alg: "ECDH-P256", jwk: kp.pub, createdAt: Date.now() });
  return { kp, created: true };
}

async function tinyPng(): Promise<Blob> {
  const cv = document.createElement("canvas");
  cv.width = cv.height = 32;
  const g = cv.getContext("2d")!;
  g.fillStyle = "#2f6f8f";
  g.fillRect(0, 0, 32, 32);
  g.fillStyle = "#ffffff";
  g.fillRect(8, 8, 16, 16);
  return new Promise((r) => cv.toBlob((b) => r(b!), "image/png"));
}

function trayIcon(): string {
  const cv = document.createElement("canvas");
  cv.width = cv.height = 32;
  const g = cv.getContext("2d")!;
  g.fillStyle = "#2f6f8f";
  g.beginPath();
  g.arc(16, 16, 14, 0, Math.PI * 2);
  g.fill();
  return cv.toDataURL("image/png");
}

/** Build a PDF of about `bytes` (a valid one-page PDF padded with comment lines). */
export function paddedPdf(bytes: number): Blob {
  const head = "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\n";
  const xrefAt = head.length;
  const tail = `xref\n0 4\n0000000000 65535 f \n0000000009 00000 n \n0000000052 00000 n \n0000000101 00000 n \ntrailer<</Size 4/Root 1 0 R>>\nstartxref\n${xrefAt}\n%%EOF\n`;
  const line = "%" + "0".repeat(1022) + "\n";
  const n = Math.max(0, Math.floor((bytes - head.length - tail.length) / line.length));
  const parts: string[] = [head, tail];
  const chunk = line.repeat(1024);
  for (let i = 0; i < Math.floor(n / 1024); i++) parts.push(chunk);
  parts.push(line.repeat(n % 1024));
  return new Blob(parts, { type: "application/pdf" });
}

/** Fill the db with ~240 KB documents until a cap rejects, then delete them. */
export async function probeDbSize(c: Ctx, onProgress: (n: number, bytes: number) => void, maxDocs = 400): Promise<Omit<Result, "at">> {
  const db = c.p.caps.db!;
  const filler = "z".repeat(240 * 1024);
  let n = 0;
  let stop = "";
  while (n < maxDocs) {
    let tries = 0;
    for (;;) {
      try {
        await db.doc(`spikefill/f${n}`).set({ n, at: Date.now(), pad: filler });
        break;
      } catch (e) {
        const k = code(e);
        if (k === "resource_exhausted" && tries++ < 5) {
          await sleep(2000 * tries);
          continue;
        }
        stop = `${k}: ${(e as { message?: string }).message ?? ""}`;
        break;
      }
    }
    if (stop) break;
    n++;
    onProgress(n, n * filler.length);
  }
  let deleted = 0;
  for (let i = 0; i <= n; i++) {
    await db.doc(`spikefill/f${i}`).delete().then(() => deleted++, () => {});
  }
  const mb = ((n * filler.length) / 1024 / 1024).toFixed(1);
  return {
    status: stop.startsWith("quota_exceeded") ? "pass" : "partial",
    evidence: `wrote ${n} docs of 240 KiB (${mb} MiB) before: ${stop || "reached the probe limit of " + maxDocs + " docs"}\ndeleted ${deleted} probe docs afterwards`,
  };
}
