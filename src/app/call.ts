// Calls. Audio and video can't run inside Claude's frame, so a call runs on a
// separate page (VITE_CALL_URL) that Messenger opens in a new tab. Messenger
// carries the call's setup for it: the call page hands its offers and answers
// to Messenger (postMessage to the window that opened it), Messenger passes
// them over its live room to the other people's Messenger, and theirs hand
// them to their call page. Setup is encrypted by the call page with a key from
// the call link, so Messenger and the room only see opaque text. Once two
// people are connected, everything else goes directly between them.
//
// Where the call page opens without a link back to Messenger (the Claude
// desktop app opens it in the default browser), the page uses a public relay
// for the same encrypted setup instead, so it still connects.

import { signal } from "@preact/signals";
import * as S from "./store";
import { inQuiet } from "./notify";
import { startRingtone, stopRingtone } from "./ringtone";
import { onCall } from "./status";
import { cleanLines, transcriptText } from "./ask";
import { sendFile, MAX_RELAYED } from "./files";
import { MAX_FILE } from "./model";
import { inAppActive, inAppCalls, inAppIn, joinInApp, leave as leaveInApp, setInAppOff } from "./incall";

/** The call page's address, set at build time. Empty: calls are off. */
export const CALL_URL = ((import.meta.env.VITE_CALL_URL as string | undefined) ?? "").trim().replace(/#.*$/, "");
const CALL_ORIGIN = (() => {
  try {
    return CALL_URL ? new URL(CALL_URL).origin : "";
  } catch {
    return "";
  }
})();

const SECRET = /^[A-Za-z0-9_-]{16,64}$/;
const MAX_SIGNAL = 3600; // the room caps a message at 4 KiB

/** The secret of a call link in a message, if the message has one for our call page. */
export function callSecretIn(text: string | undefined): string | null {
  if (!CALL_URL || !text) return null;
  const at = text.indexOf(`${CALL_URL}#r=`);
  if (at < 0) return null;
  const m = /^[A-Za-z0-9_-]{16,64}/.exec(text.slice(at + CALL_URL.length + 3));
  return m ? m[0] : null;
}

/**
 * Call links this page tried to open, by secret: "waiting" until the call page
 * answers, "open" once it has, "quiet" when it didn't answer within a few
 * seconds (it opened elsewhere, or not at all).
 */
export const callState = signal<Record<string, "waiting" | "open" | "quiet">>({});
const secretOfTag = new Map<string, string>();
function setCallState(secret: string, st: "waiting" | "open" | "quiet") {
  callState.value = { ...callState.value, [secret]: st };
}

/** Call windows this page opened: their tag (a hash of the secret, as the room sees it) -> window. */
const windows = new Map<string, Window>();

async function tagOf(secret: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`messenger-call/tag/${secret}`));
  return [...new Uint8Array(d)].slice(0, 12).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function newSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** The call link for a secret. */
export const callLink = (secret: string) => `${CALL_URL}#r=${secret}`;

/**
 * This page's mark in each call: a short random word that goes on the link you
 * open (so your call page can show it to the others' call pages) and in your
 * join message (so everyone's Messenger knows the mark is you). When someone's
 * call page sees a mark leave, its Messenger can say who left.
 */
const marks = new Map<string, string>();
export function markOf(secret: string): string {
  let m = marks.get(secret);
  if (!m) {
    m = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => "abcdefghijklmnopqrstuvwxyz234567"[b & 31]).join("");
    marks.set(secret, m);
  }
  return m;
}
/** Calls between two people (a direct message): when one of them leaves, the call is over. */
const pairCalls = new Set<string>();
/**
 * The link you open to join a call: the call link with your mark, and "p=1"
 * for a call between two people, so the call page ends it when either leaves.
 */
export function joinLink(secret: string, pair?: boolean, calling?: boolean, withClaude?: boolean): string {
  if (pair) pairCalls.add(secret);
  // "o=1": you're the one calling, so the call page plays the ringing tone until someone answers.
  // "c=1": the chat has Claude, so Claude is in the call (its tile shows and the transcript starts), also on a call page with no link back here.
  const claude = withClaude ?? !!S.convs.value[chatOfCall.get(secret) ?? ""]?.claude;
  return `${callLink(secret)}&w=${markOf(secret)}${pairCalls.has(secret) ? "&p=1" : ""}${calling ? "&o=1" : ""}${claude ? "&c=1" : ""}`;
}
/**
 * A link that ends the call in the browser it opens in: the call page it loads
 * tells the call's own tab there to hang up. For when Messenger has no link to
 * the call's tab (the desktop app opens calls in your browser).
 */
export const endLink = (secret: string, all: boolean) => `${callLink(secret)}&end=${all ? "all" : "me"}`;
/** Whether this page can reach the call's tab itself. */
export const callLinked = (secret: string) => callState.value[secret] === "open";

// Every way into a call is a real link (<a href target=_blank rel=opener>):
// the person's own click on it opens the call page. Opening it from script
// (window.open) is refused for many viewers, outside guests among them, and
// more so after an await. Click handlers only do the bookkeeping beside it.

/**
 * Open the call in its own small browser window (no tabs) instead of a tab,
 * where the browser allows it. Runs in the click, before the link's own
 * action: when the window opens, the link's tab is cancelled; when it's
 * refused (outside guests, some browsers), the link opens its tab as before.
 * The desktop app hands every new window to your default browser, so there
 * the link alone opens it, and only once.
 */
export function popCall(e: MouseEvent, secret: string) {
  if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
  const w = Math.min(1100, screen.availWidth - 40);
  const h = Math.min(760, screen.availHeight - 60);
  if (inAppCalls()) {
    // The installed app's window allows calls: the call runs right here (callOpened starts it).
    e.preventDefault();
    inAppNext = secret;
    return;
  }
  if (mayRunPrograms() && S.platform()?.caps.desktop?.childProcess) {
    // Messenger installed as its own app: the call opens in a browser app window.
    e.preventDefault();
    void appWindow(secret, w, h);
    return;
  }
  if (/Electron|Claude\//.test(navigator.userAgent)) return;
  const left = Math.max(0, Math.round((screen.availWidth - w) / 2));
  const top = Math.max(0, Math.round((screen.availHeight - h) / 2));
  let win: Window | null = null;
  try {
    win = window.open((e.currentTarget as HTMLAnchorElement | null)?.href || joinLink(secret), "", `popup=yes,width=${w},height=${h},left=${left},top=${top}`);
  } catch {
    win = null;
  }
  if (win) e.preventDefault();
}

// ---- the installed app: the call in its own app window ---------------------------
// The installed Messenger app may run programs ("full-access"). It opens the
// call in Edge or Chrome as an app window (no tabs, no address bar) with its
// own profile, so that window is its own process: ending the call in Messenger
// closes it, and closing it tells Messenger you left. The profile keeps the
// camera and microphone answer for next time. Closing or reloading Messenger
// ends the window too.

/**
 * Whether this published page asks for "full-access" (its manifest tag says so).
 * Claude refuses to publish that while outside people are invited to the
 * artifact, so the tag leaves it out for now and calls open in the browser.
 */
function mayRunPrograms(): boolean {
  try {
    const m = JSON.parse(document.getElementById("claude-artifacts-manifest")?.textContent ?? "{}") as { permissions?: unknown };
    return Array.isArray(m.permissions) && m.permissions.includes("full-access");
  } catch {
    return false;
  }
}

/** The browser process showing each call, by secret. */
const procs = new Map<string, { kill(): Promise<unknown> }>();

async function browserPaths(): Promise<{ list: string[]; profile: string; plat: string }> {
  const d = S.platform()?.caps.desktop;
  const plat = (await d?.os?.platform().catch(() => "")) ?? "";
  const home = (await d?.os?.homedir().catch(() => "")) ?? "";
  if (plat === "win32")
    return {
      plat,
      profile: `${home}\\AppData\\Local\\ClaudeMessenger\\CallWindow`,
      list: [
        "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
        "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
        "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
        "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
        `${home}\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe`,
      ],
    };
  return {
    plat,
    profile: `${home}/.claude-messenger/call-window`,
    list:
      plat === "darwin"
        ? [
            "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            "/Applications/Chromium.app/Contents/MacOS/Chromium",
          ]
        : ["/usr/bin/microsoft-edge", "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"],
  };
}

function cantOpen(err: unknown) {
  const why = err instanceof Error ? err.message : String(err);
  S.notice.value = `Couldn't open the call window (${why}). Open the call link in your browser instead.`;
}

async function appWindow(secret: string, w: number, h: number) {
  const d = S.platform()?.caps.desktop;
  const cp = d?.childProcess;
  if (!d || !cp) return;
  if (procs.has(secret)) return; // its window is open already
  const link = joinLink(secret);
  // One call at a time: a window still open for another call ends that one.
  for (const [s, p] of procs) {
    procs.delete(s);
    void p.kill().catch(() => {});
    leftCall(s);
  }
  try {
    const { list, profile, plat } = await browserPaths();
    let path = "";
    for (const p of list) if (!path && (await d.fs?.exists(p).catch(() => false))) path = p;
    if (!path) {
      // No Edge or Chrome: the default browser, as a plain tab.
      await cp.exec(plat === "win32" ? `start "" "${link}"` : plat === "darwin" ? `open "${link}"` : `xdg-open "${link}"`);
      return;
    }
    const left = Math.max(0, Math.round((screen.availWidth - w) / 2));
    const top = Math.max(0, Math.round((screen.availHeight - h) / 2));
    const proc = cp.spawn(path, [
      `--app=${link}`,
      `--user-data-dir=${profile}`,
      `--window-size=${w},${h}`,
      `--window-position=${left},${top}`,
      "--no-first-run",
      "--no-default-browser-check",
    ]);
    const started = Date.now();
    procs.set(secret, proc);
    updateOnCall();
    proc.on("error", (err) => {
      if (procs.get(secret) !== proc) return;
      procs.delete(secret);
      cantOpen(err);
      updateOnCall();
    });
    proc.on("exit", () => {
      if (procs.get(secret) !== proc) return;
      procs.delete(secret);
      // Gone at once: it handed the window to a browser already running, so we can't follow it.
      if (Date.now() - started > 3000) leftCall(secret);
      updateOnCall();
    });
    void proc.pid.then((pid) => pid && setCallState(secret, "open"));
  } catch (err) {
    cantOpen(err);
  }
}

/** A call link clicked in the installed app, to start in its window once its chat is known. */
let inAppNext = "";

/** Chat of each call this page has joined, so it can say when you left. */
const convOfSecret = new Map<string, string>();
/** Chat of each call this page has opened, kept after you leave (you may join again from the call's tab). */
const chatOfCall = new Map<string, string>();

/** Watch for the call page a call link just opened to answer. */
export function callOpened(secret: string, conv?: string) {
  if (!CALL_URL || !SECRET.test(secret)) return;
  if (conv) {
    convOfSecret.set(secret, conv);
    chatOfCall.set(secret, conv);
  }
  if (ringing.value?.secret === secret) stopRinging();
  if (inAppNext === secret && conv) {
    inAppNext = "";
    setCallState(secret, "open");
    void joinInApp(conv, secret, S.convs.value[conv]?.kind === "dm", markOf(secret), (all) => {
      if (callState.value[secret] === "open") setCallState(secret, "quiet");
      if (!all) return leftCall(secret);
      convOfSecret.delete(secret);
      S.post(conv, `${evText("end", secret)} all`);
      updateOnCall();
    }).then(updateOnCall);
    return;
  }
  void tagOf(secret).then((tag) => secretOfTag.set(tag, secret));
  setCallState(secret, "waiting");
  setTimeout(() => {
    if (callState.value[secret] === "waiting") setCallState(secret, "quiet");
  }, 6000);
}

// ---- calls in the chat --------------------------------------------------------
// A call leaves short messages that carry its link (encrypted like any other
// message in a direct chat): start, ring (rang again), join and end. Messenger
// never shows them as messages; each call shows as one line, such as "Missed
// call from Ana" or "Call · 12 min". Messages from before version 25 ("Started
// a call…", "Calling again…") read as start and ring.

export type CallEv = "start" | "ring" | "join" | "end";
const EV = /^📞call:(start|ring|join|end)\b/;

/** The call event a message carries, if it is one. */
export function callEvent(text: string | undefined): { ev: CallEv; secret: string; all?: boolean; mark?: string; of?: string } | null {
  const secret = callSecretIn(text);
  if (!secret || !text) return null;
  const m = EV.exec(text.trimStart());
  if (!m) return { ev: /Calling again/.test(text) ? "ring" : "start", secret };
  const t = text.trimEnd();
  if (m[1] === "end") {
    // "end … all" (version 26): the call ended for everyone. Version 25 reads it as a plain end.
    if (/ all$/.test(t)) return { ev: "end", secret, all: true };
    // "end … for=<who>" (version 38): someone else's call page saw this person leave.
    const of = / for=([A-Za-z0-9_-]{1,64})$/.exec(t);
    return of ? { ev: "end", secret, of: of[1] } : { ev: "end", secret };
  }
  // "… w=<mark>" (version 38): the sender's mark in this call.
  const w = / w=([a-z2-7]{6,16})$/.exec(t);
  return w ? { ev: m[1] as CallEv, secret, mark: w[1] } : { ev: m[1] as CallEv, secret };
}
const evText = (ev: CallEv, secret: string) => `📞call:${ev} ${callLink(secret)}${ev === "end" ? "" : ` w=${markOf(secret)}`}`;

/** A call started in a chat this long ago no longer counts as running there. */
export const CALL_ACTIVE_MS = 2 * 60 * 60 * 1000;
const RING_MS = 90_000;

export interface CallInfo {
  secret: string;
  /** Who started it, and when. */
  by: string;
  at: number;
  /** The id of its first message, where its line shows. */
  first: string;
  /** When it last rang. */
  ringAt: number;
  /** Who joined it, first time each. */
  joined: Map<string, number>;
  /** Who is known to have left it, and when (unknown when the call page opened elsewhere). */
  left: Map<string, number>;
  /** Marks seen in its join messages, and whose they are. */
  marks: Map<string, string>;
}

/** The calls in a chat, in the order they started. */
export function callsIn(conv: string): CallInfo[] {
  const out = new Map<string, CallInfo>();
  const pair = S.convs.value[conv]?.kind === "dm";
  const msgs = S.messagesOf(conv)
    .filter((m) => !m.del && !m.ai && !m.sealed)
    .sort((a, b) => a.st - b.st);
  for (const m of msgs) {
    const e = callEvent(m.text);
    if (!e) continue;
    let c = out.get(e.secret);
    if (!c) {
      c = { secret: e.secret, by: m.by, at: m.st, first: m.id, ringAt: m.st, joined: new Map([[m.by, m.st]]), left: new Map(), marks: new Map() };
      if (e.mark) c.marks.set(e.mark, m.by);
      out.set(e.secret, c);
      continue;
    }
    if (e.ev === "end") {
      // Said for someone else: it counts only for a person who is in the call.
      if (e.of) {
        if (c.joined.has(e.of) && !c.left.has(e.of)) c.left.set(e.of, m.st);
      } else c.left.set(m.by, m.st);
      if (e.all) for (const u of c.joined.keys()) if (!c.left.has(u)) c.left.set(u, m.st);
      // Between two people the call is over once one has left: the other's call page hangs up too.
      // A group call goes on until everyone has left, or whoever started it ends it.
      const still = [...c.joined.keys()].filter((u) => !c.left.has(u));
      if (pair && c.joined.size > 1 && still.length === 1) c.left.set(still[0]!, m.st);
    }
    else {
      if (e.mark) c.marks.set(e.mark, m.by);
      if (e.ev === "ring" || e.ev === "start") c.ringAt = m.st;
      if (!c.joined.has(m.by)) c.joined.set(m.by, m.st);
      c.left.delete(m.by);
    }
  }
  return [...out.values()];
}

/** Whether someone may still be in the call. */
export function callLive(c: CallInfo, now = Date.now()): boolean {
  if (now - c.at >= CALL_ACTIVE_MS || ![...c.joined.keys()].some((u) => !c.left.has(u))) return false;
  // Nobody answered and it has stopped ringing: it was missed, and the next Call starts afresh.
  return c.joined.size > 1 || now - c.ringAt < RING_MS;
}

/** What a call's line says, for this viewer. */
export function callLine(c: CallInfo, now = Date.now()): { text: string; kind: "ringing" | "missed" | "live" | "done" } {
  const uid = S.me.value?.uid;
  const live = callLive(c, now);
  const others = [...c.joined.keys()].filter((u) => u !== c.by);
  const who = S.nameOf(c.by);
  if (!others.length) {
    if (live && now - c.ringAt < RING_MS) return { kind: "ringing", text: c.by === uid ? "You're calling…" : `${who} is calling…` };
    return { kind: "missed", text: c.by === uid ? "You called · no answer" : `Missed call from ${who}` };
  }
  if (live) return { kind: "live", text: `Call in progress · started by ${c.by === uid ? "you" : who}` };
  const answered = Math.min(...others.map((u) => c.joined.get(u)!));
  const ended = c.left.size ? Math.max(...c.left.values()) : 0;
  return { kind: "done", text: ended > answered ? `Call · ${duration(ended - answered)}` : "Call" };
}

export function duration(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

/** The newest call in a chat that someone may still be in. */
export function activeCall(conv: string, now = Date.now()): CallInfo | null {
  const live = callsIn(conv).filter((c) => callLive(c, now));
  return live[live.length - 1] ?? null;
}

/** A new call's secret per chat, made before the click so the Call link can point at it. */
const nextSecret = new Map<string, string>();

/** Where a chat's Call link goes: the call running there, or a new one. */
export function callTarget(conv: string): { secret: string; live: CallInfo | null } {
  const live = activeCall(conv);
  if (live) return { secret: live.secret, live };
  let s = nextSecret.get(conv);
  if (!s) nextSecret.set(conv, (s = newSecret()));
  return { secret: s, live: null };
}

/**
 * The click on a chat's Call link (the link opens the call page itself).
 * Starts a call, or joins the one running; joining after the ring has ended,
 * with nobody else in it, rings the others again.
 */
export function callClicked(conv: string, secret: string) {
  if (ringing.value?.conv === conv) stopRinging();
  const live = activeCall(conv);
  const uid = S.me.value?.uid ?? "";
  if (!live || live.secret !== secret) {
    nextSecret.delete(conv);
    S.post(conv, evText("start", secret));
  } else if (Date.now() - live.ringAt > RING_MS && ![...live.joined.keys()].some((u) => u !== uid && !live.left.has(u))) {
    S.post(conv, evText("ring", secret));
  } else if (!live.joined.has(uid) || live.left.has(uid)) {
    S.post(conv, evText("join", secret));
  }
  callOpened(secret, conv);
}

/** The click on the Call link beside a person: their direct message, then its call. */
export function personCallClicked(uid: string, secret: string) {
  const conv = S.openDm(uid);
  S.openConv(conv);
  callClicked(conv, secret);
}

// Where the call opened with no link back (the desktop app hands it to your
// browser), Messenger can't hear that it ended. What it can see is you coming
// back to its window after time away. If you then stay, it takes the call as
// over for you: between two people that ends it, in a group you've left it.
const AWAY_MS = 8000;
const BACK_MS = 2000;
let lastHere = Date.now();
let lastActive = 0;
let backT = 0;
// Using the page counts as being here too: its frame doesn't always get the focus back by itself.
for (const ev of ["pointerdown", "pointermove", "keydown", "wheel"]) window.addEventListener(ev, () => (lastActive = Date.now()), { capture: true, passive: true });
setInterval(() => {
  if (document.visibilityState !== "visible" || !(document.hasFocus() || Date.now() - lastActive < 1500)) return;
  const now = Date.now();
  const away = now - lastHere;
  lastHere = now;
  if (away < AWAY_MS) return;
  clearTimeout(backT);
  // Stayed in Messenger since coming back (the timer above keeps lastHere fresh while you're here).
  backT = window.setTimeout(() => Date.now() - lastHere < 1500 && closeUnheard(now), BACK_MS);
}, 500);

/** Close, for you, the calls this page can't hear from that you joined before going away. */
function closeUnheard(back: number) {
  const uid = S.me.value?.uid ?? "";
  for (const conv of Object.keys(S.convs.value)) {
    for (const c of callsIn(conv)) {
      if (!callLive(c) || !inCall(c) || callLinked(c.secret) || procs.has(c.secret)) continue;
      if ((c.joined.get(uid) ?? Infinity) + AWAY_MS > back) continue;
      endCall(conv, c.secret, S.convs.value[conv]?.kind === "dm");
    }
  }
}

// In a group, the last person the chat still counts as in the call may have
// left without their Messenger hearing (their call ran in a browser and they
// haven't come back to Messenger). So after you leave a group call, if just one
// other person is counted in it and nothing changes for a while, say they've
// left too: the call closes. Their Messenger says otherwise if it can see their
// call tab is open.
const ALONE_MS = 5000;
function soloCheck(conv: string, secret: string) {
  if (S.convs.value[conv]?.kind !== "group") return;
  setTimeout(() => {
    const uid = S.me.value?.uid ?? "";
    const c = callsIn(conv).find((x) => x.secret === secret);
    if (!c || !callLive(c) || c.joined.size < 2) return;
    const still = [...c.joined.keys()].filter((u) => !c.left.has(u));
    if (still.length !== 1 || still[0] === uid) return;
    S.post(conv, `${evText("end", secret)} for=${still[0]}`);
  }, ALONE_MS);
}
setInterval(() => {
  const uid = S.me.value?.uid ?? "";
  for (const [secret, conv] of convOfSecret) {
    if (callState.value[secret] !== "open") continue;
    const c = callsIn(conv).find((x) => x.secret === secret);
    if (c && c.left.has(uid)) S.post(conv, evText("join", secret));
  }
}, 5000);

/** Whether you're in this call, as far as the chat knows. */
export function inCall(c: CallInfo): boolean {
  const uid = S.me.value?.uid ?? "";
  return c.joined.has(uid) && !c.left.has(uid);
}

/**
 * Leave a call from Messenger (the button on its line), for when its tab closed
 * without Messenger hearing, as when it opened in another browser. In a direct
 * message, or with everyone: the call ends for all.
 */
export function endCall(conv: string, secret: string, all: boolean) {
  convOfSecret.delete(secret);
  const proc = procs.get(secret);
  procs.delete(secret);
  void proc?.kill().catch(() => {});
  hangUp(secret, all);
  if (ringing.value?.secret === secret) stopRinging();
  S.post(conv, `${evText("end", secret)}${all ? " all" : ""}`);
  if (!all) soloCheck(conv, secret);
  updateOnCall();
}

/**
 * Tell the call's tab (when this page has a link to it) to leave the call, or
 * to end it for everyone: it passes that to the other call pages directly, so
 * their tabs hang up too. Then close the tab if the browser lets us.
 */
function hangUp(secret: string, all: boolean) {
  if (inAppIn(secret)) {
    leaveInApp(all, false);
    if (callState.value[secret] === "open") setCallState(secret, "quiet");
  }
  void tagOf(secret).then((tag) => {
    const w = windows.get(tag);
    windows.delete(tag);
    if (callState.value[secret] === "open") setCallState(secret, "quiet");
    if (w) {
      try {
        w.postMessage({ mc: "end", all }, CALL_ORIGIN);
      } catch {}
      setTimeout(() => {
        try {
          w.close();
        } catch {}
      }, 900);
    }
    updateOnCall();
  });
}

/** The call's "Open in browser" link was clicked: leave here, the call page takes over (calls open there from now on). */
export function toBrowser(secret: string) {
  setInAppOff(true);
  leaveInApp(false, false);
  if (callState.value[secret] === "open") setCallState(secret, "quiet");
  updateOnCall();
}

/** Note in the chat that you left a call (when this page knows: the call page said so, or its tab closed). */
function leftCall(secret: string) {
  const conv = convOfSecret.get(secret);
  if (!conv) return;
  convOfSecret.delete(secret);
  // Between two people, one leaving ends the call.
  S.post(conv, `${evText("end", secret)}${S.convs.value[conv]?.kind === "dm" ? " all" : ""}`);
  soloCheck(conv, secret);
  updateOnCall();
}

// ---- incoming calls -------------------------------------------------------------

/** An incoming call shown on the page until it is joined, dismissed or rings out. */
export const ringing = signal<{ conv: string; secret: string; by: string; at: number } | null>(null);
let ringT = 0;

/** Whether a call should still ring here: nobody hung up on it, it isn't over, and you're not in it. */
function stillRinging(conv: string, secret: string): boolean {
  const c = callsIn(conv).find((x) => x.secret === secret);
  if (!c) return true; // its first message hasn't reached the chat yet
  const uid = S.me.value?.uid ?? "";
  if (Date.now() - c.ringAt >= RING_MS || !callLive(c)) return false;
  if (c.left.has(c.by)) return false;
  return !(c.joined.has(uid) && !c.left.has(uid));
}

/** Stop the ring if the call it's for has ended or been answered here. */
function checkRinging() {
  const r = ringing.value;
  if (r && !stillRinging(r.conv, r.secret)) stopRinging();
}

export function stopRinging() {
  ringing.value = null;
  clearTimeout(ringT);
  stopRingtone();
  S.setTrayCall(null);
}

/** The click on the ringing call's Join link. */
export function answerRing() {
  const r = ringing.value;
  if (!r) return;
  stopRinging();
  S.openConv(r.conv);
  S.post(r.conv, evText("join", r.secret));
  callOpened(r.secret, r.conv);
}

S.newMsgHooks.push((conv, m, text) => {
  const e = m.ai ? null : callEvent(text);
  if (!e) return false;
  if (e.ev === "join" || e.ev === "end") {
    // Answered from another of my devices: stop ringing here too.
    if (m.by === S.me.value?.uid && ringing.value?.secret === e.secret) stopRinging();
    // The caller hung up, or the call ended for everyone: stop once the message is in the chat.
    if (e.ev === "end" && ringing.value?.secret === e.secret) setTimeout(checkRinging, 0);
    // Ended for everyone by someone else, or ended from another of my devices: this page's call tab hangs up too.
    if (e.ev === "end" && !e.of && Date.now() - m.st < 60_000 && (e.all || m.by === S.me.value?.uid) && convOfSecret.has(e.secret)) {
      convOfSecret.delete(e.secret);
      hangUp(e.secret, false);
    }
    return true;
  }
  // A call that started a while ago, one you're already in, one that has ended, or one in a muted chat, doesn't ring.
  if (Date.now() - m.st > RING_MS || S.chatMode(conv) === "mute" || convOfSecret.has(e.secret) || !stillRinging(conv, e.secret)) return true;
  const c = S.convs.value[conv];
  const who = S.nameOf(m.by);
  const where = c && c.kind === "group" ? ` in ${S.convTitle(c)}` : "";
  ringing.value = { conv, secret: e.secret, by: m.by, at: Date.now() };
  clearTimeout(ringT);
  ringT = window.setTimeout(stopRinging, RING_MS);
  // No sound in quiet hours; the banner still shows.
  if (!inQuiet(S.notifyPrefs.value.quiet, new Date())) startRingtone();
  const label = `📞 Join ${who}'s call`.slice(0, 60);
  S.setTrayCall({ label, href: joinLink(e.secret) });
  if (S.isAway())
    void S.systemNotify(`📞 ${who} is calling${where}. Open RoomTalk and press Join, or pick "${label}" on its tray icon.`);
  return true;
});

// ---- carrying setup between call pages ---------------------------------------

interface FromPage {
  mc: "ready" | "signal" | "bye" | "joined" | "gone" | "ask" | "rec" | "sum";
  tag?: string;
  data?: unknown;
  /** With "gone": the mark of the person whose call page left. */
  w?: unknown;
}

window.addEventListener("message", (e: MessageEvent) => {
  if (!CALL_ORIGIN || e.origin !== CALL_ORIGIN || !e.source) return;
  const m = e.data as FromPage;
  if (!m || typeof m !== "object" || typeof m.tag !== "string" || !/^[0-9a-f]{24}$/.test(m.tag)) return;
  const src = e.source as Window;
  const known = windows.get(m.tag);
  // Only a call page this Messenger opened may speak for that call.
  if (known && known !== src) return;
  if (!known) {
    if (!openedByLink(src)) return;
    windows.set(m.tag, src);
  }
  if (m.mc === "bye") {
    // You left the call in its tab (the tab may stay open on its first screen).
    const secret = secretOfTag.get(m.tag);
    if (secret) leftCall(secret);
    return;
  }
  if (m.mc === "joined") {
    // You pressed Join in the call's tab: after leaving there, that's joining again.
    const secret = secretOfTag.get(m.tag);
    const conv = secret && chatOfCall.get(secret);
    if (!secret || !conv) return;
    setCallState(secret, "open");
    convOfSecret.set(secret, conv);
    const c = callsIn(conv).find((x) => x.secret === secret);
    if (c && !inCall(c) && S.myRole.value !== "reader") S.post(conv, evText("join", secret));
    updateOnCall();
    return;
  }
  if (m.mc === "gone") {
    // Your call page saw someone leave whose own Messenger may not know (their call opened in another program).
    const secret = secretOfTag.get(m.tag);
    const conv = secret && chatOfCall.get(secret);
    if (!secret || !conv || typeof m.w !== "string") return;
    const c = callsIn(conv).find((x) => x.secret === secret);
    const who = c?.marks.get(m.w);
    if (c && who && who !== S.me.value?.uid && c.joined.has(who) && !c.left.has(who) && S.myRole.value !== "reader")
      S.post(conv, `${evText("end", secret)} for=${who}`);
    return;
  }
  if (m.mc === "ready") {
    const secret = secretOfTag.get(m.tag);
    if (secret) setCallState(secret, "open");
    const conv = secret ? S.convs.value[chatOfCall.get(secret) ?? ""] : undefined;
    src.postMessage(
      {
        mc: "ready",
        name: S.me.value ? S.nameOf(S.me.value.uid) : "",
        // What this Messenger can do for the call: ask Claude, and keep recordings in the chat (largest part).
        claude: !!conv?.claude,
        ask: !!conv && S.canAsk(),
        store: !!conv && S.myRole.value !== "reader" ? (S.me.value?.canStore ? MAX_FILE : MAX_RELAYED) : 0,
      },
      CALL_ORIGIN,
    );
    return;
  }
  if (m.mc === "ask" || m.mc === "rec" || m.mc === "sum") return void fromCallPage(m.tag, src, m as unknown as Record<string, unknown>);
  if (m.mc === "signal" && typeof m.data === "string" && m.data.length <= MAX_SIGNAL) {
    const room = S.platform()?.caps.room;
    if (!room) return void src.postMessage({ mc: "error", text: "Messenger isn't connected right now." }, CALL_ORIGIN);
    void room.emit("post", { call: { tag: m.tag, data: m.data } }).catch(() => {
      src.postMessage({ mc: "error", text: "Messenger couldn't pass the call setup on. Your access may not allow it." }, CALL_ORIGIN);
    });
  }
});

/** The call page asks Messenger for Claude, or hands it a recording: only for the chat this call belongs to. */
async function fromCallPage(tag: string, src: Window, m: Record<string, unknown>) {
  const secret = secretOfTag.get(tag);
  const conv = secret ? chatOfCall.get(secret) : undefined;
  const id = typeof m.id === "string" ? m.id.slice(0, 40) : "";
  const answer = (x: Record<string, unknown>) => src.postMessage({ ...x, id }, CALL_ORIGIN);
  if (!conv || !S.convs.value[conv]) return answer({ mc: m.mc === "ask" ? "answer" : "stored", err: "RoomTalk doesn't know this call's chat any more." });
  if (m.mc === "ask") {
    const q = typeof m.q === "string" ? m.q.trim().slice(0, 300) : "";
    if (!q) return;
    const people = Array.isArray(m.people) ? m.people.filter((x): x is string => typeof x === "string").slice(0, 12) : [];
    // A question passed on from someone else in the call (their call page has no RoomTalk behind it): it is asked in their name.
    const asker = typeof m.asker === "string" ? m.asker.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 40) : "";
    try {
      answer({ mc: "answer", text: await S.askInCall(conv, q, cleanLines(m.lines), people, asker || undefined) });
    } catch (e) {
      answer({ mc: "answer", err: String(e) });
    }
    return;
  }
  if (m.mc === "sum") {
    const ok = await S.summarizeCall(conv, cleanLines(m.lines)).catch(() => false);
    return answer({ mc: "stored", what: "summary", ok });
  }
  // A recording part or the transcript: shared in the chat like a file from the 📎 button.
  if (S.myRole.value === "reader") return answer({ mc: "stored", err: "You're read-only in RoomTalk, so recordings can't be shared from here." });
  const name = typeof m.name === "string" ? m.name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").trim().slice(0, 120) : "";
  let blob: Blob | null = m.blob instanceof Blob ? m.blob : null;
  if (!blob && Array.isArray(m.lines)) blob = new Blob([transcriptText(typeof m.title === "string" ? m.title.slice(0, 120) : "Call transcript", cleanLines(m.lines, 1_000_000))], { type: "text/plain" });
  if (!name || !blob) return;
  const limit = S.me.value?.canStore ? MAX_FILE : MAX_RELAYED;
  if (blob.size > limit) return answer({ mc: "stored", err: `Too big for the chat (${Math.round(blob.size / 1048576)} MB; the limit here is ${Math.round(limit / 1048576)} MB).` });
  // A recording with sound only is still a WebM file: Claude's file storage takes it as video/webm.
  const type = /\.webm$/i.test(name) ? "video/webm" : /\.txt$/i.test(name) ? "text/plain" : blob.type;
  try {
    await sendFile(conv, new File([blob], name, { type }));
    answer({ mc: "stored", name, ok: true });
  } catch {
    answer({ mc: "stored", name, err: "RoomTalk couldn't share it in the chat." });
  }
}

/** Whether this window is a tab we opened (window.open or the rel=opener link). */
function openedByLink(src: Window): boolean {
  try {
    return src.opener === window;
  } catch {
    return false;
  }
}

S.roomHooks.push((_by, sameTab, data) => {
  if (sameTab || !data || typeof data !== "object") return;
  const c = (data as { call?: { tag?: unknown; data?: unknown } }).call;
  if (!c || typeof c.tag !== "string" || typeof c.data !== "string" || c.data.length > MAX_SIGNAL) return;
  const w = windows.get(c.tag);
  if (!w) return;
  if (w.closed) return void windows.delete(c.tag);
  w.postMessage({ mc: "signal", data: c.data }, CALL_ORIGIN);
});

// A call tab this page knows of that closed without saying goodbye: you left that call.
setInterval(() => {
  checkRinging();
  for (const [tag, w] of windows) {
    if (!w.closed) continue;
    windows.delete(tag);
    const secret = secretOfTag.get(tag);
    if (secret) {
      if (callState.value[secret] === "open") setCallState(secret, "quiet");
      leftCall(secret);
    }
  }
  updateOnCall();
}, 3000);

/** Whether you're in a call: a call tab of this page is open, or a call you joined here has someone else in it. */
function updateOnCall() {
  const uid = S.me.value?.uid ?? "";
  let on = procs.size > 0 || inAppActive();
  if (!on)
    for (const [secret, conv] of convOfSecret) {
      if (callState.value[secret] === "open") {
        on = true;
        break;
      }
      const c = callsIn(conv).find((x) => x.secret === secret);
      if (c && callLive(c) && [...c.joined.keys()].some((u) => u !== uid && !c.left.has(u))) {
        on = true;
        break;
      }
    }
  if (onCall.value !== on) onCall.value = on;
}
