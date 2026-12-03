// Messenger call page: a small-group call where every browser connects
// directly to every other one (a mesh).
//
// There is no server of our own. Messenger opens this page with the Join call
// button and carries its setup: this page hands each offer and answer to the
// Messenger tab that opened it (postMessage), Messenger passes it over its live
// room to the others' Messenger, and theirs hand it to their call page. Each
// setup message is encrypted here with a key from the call link (#r=...), so
// Messenger and Claude's servers only see opaque text. Once two browsers have
// a data channel, everything else (audio, video, screen share, leaving) is
// negotiated over that channel directly.
//
// When the page has no Messenger tab behind it (the Claude desktop app opens
// links in the default browser, which cuts that link), the same sealed setup
// also goes through public relays: a WebTorrent tracker ("relays" in
// call-config) and public MQTT brokers ("mqtt"). Each passes short messages
// between browsers that name the same id (a hash of the call secret); they see
// that id, the browsers' network addresses and ciphertext. All routes run side
// by side and copies are handled once, so one working route is enough.
"use strict";

const CONFIG = (() => {
  try {
    return JSON.parse(document.getElementById("call-config").textContent);
  } catch {
    return {};
  }
})();
const ICE = Array.isArray(CONFIG.iceServers) ? CONFIG.iceServers : [];
const wssList = (v) => (Array.isArray(v) ? v.filter((u) => typeof u === "string" && /^wss:\/\/[^\s]+$/.test(u)) : []);
const RELAYS = wssList(CONFIG.relays);
const BROKERS = wssList(CONFIG.mqtt);
const MAX_PEERS = 11; // others, so 12 people in all; above 6, cameras pause (see adaptVideo)
const VIDEO_MAX_PEOPLE = 6;
const MAX_SIGNAL = 3600; // Messenger's room takes up to 4 KiB a message
const OFFER_TIMEOUT = 30_000;

// ---- TURN relays ------------------------------------------------------------------
// "turn" in call-config lists relay (TURN) servers, each either with fixed
// credentials {name, urls, username, credential} or with an address that hands
// out short-lived ones {name, credentialsUrl} (a JSON list of ICE servers, as
// Metered's Open Relay gives). At start each relay is probed: how fast it hands
// this browser a relay address. Connections use STUN plus the fastest relay;
// when a connection's quality stays poor (round trip or packet loss), it moves
// to the next relay, and after the last one back to STUN only.
const TURN_LIST = Array.isArray(CONFIG.turn) ? CONFIG.turn.filter((t) => t && typeof t === "object").slice(0, 8) : [];
const turnUrl = (u) => typeof u === "string" && /^turns?:[^\s]+$/.test(u);
const cleanServer = (x) => {
  if (!x || typeof x !== "object") return null;
  const urls = (Array.isArray(x.urls) ? x.urls : [x.urls]).filter((u) => turnUrl(u));
  if (!urls.length || typeof x.username !== "string" || typeof x.credential !== "string") return null;
  return { urls, username: x.username, credential: x.credential };
};
/** Working relays, fastest first: {name, servers, ms}. */
let turnRank = [];
async function loadRelay(t) {
  if (typeof t.credentialsUrl === "string" && /^https:\/\/[^\s]+$/.test(t.credentialsUrl)) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 4000);
    try {
      const r = await fetch(t.credentialsUrl, { signal: ctl.signal, credentials: "omit", referrerPolicy: "no-referrer" });
      const j = await r.json();
      const list = (Array.isArray(j) ? j : j && j.iceServers) || [];
      return list.map(cleanServer).filter(Boolean);
    } finally {
      clearTimeout(timer);
    }
  }
  const one = cleanServer(t);
  return one ? [one] : [];
}
/** How long the relay takes to give us a relay address, or Infinity. */
async function probeRelay(servers) {
  if (typeof RTCPeerConnection !== "function") return Infinity;
  const pc = new RTCPeerConnection({ iceServers: servers, iceTransportPolicy: "relay" });
  const t0 = performance.now();
  try {
    pc.createDataChannel("probe");
    const got = new Promise((res) => {
      pc.onicecandidate = (e) => {
        if (e.candidate && / typ relay /.test(e.candidate.candidate)) res(performance.now() - t0);
        if (!e.candidate) res(Infinity);
      };
      setTimeout(() => res(Infinity), 5000);
    });
    await pc.setLocalDescription(await pc.createOffer());
    return await got;
  } catch {
    return Infinity;
  } finally {
    pc.close();
  }
}
const turnKey = (t) => JSON.stringify([t.urls || null, t.username || null, t.credentialsUrl || null]);
const turnSeen = new Set();
let turnReady = Promise.resolve();
async function rankOne(t) {
  try {
    const servers = await loadRelay(t);
    if (!servers.length) return null;
    const ms = await probeRelay(servers);
    return ms < Infinity ? { name: String(t.name || "relay").slice(0, 40), servers, ms } : null;
  } catch {
    return null;
  }
}
/** Test relays we haven't seen yet and add the working ones to the ranking (8 at most in all). */
function addRelays(list) {
  const fresh = [];
  for (const t of Array.isArray(list) ? list : []) {
    if (!t || typeof t !== "object" || turnSeen.size >= 8 || turnSeen.has(turnKey(t))) continue;
    turnSeen.add(turnKey(t));
    fresh.push(t);
  }
  if (!fresh.length) return;
  turnReady = Promise.all([turnReady, Promise.all(fresh.map(rankOne))]).then(([, rs]) => {
    turnRank = [...turnRank, ...rs.filter(Boolean)].sort((a, b) => a.ms - b.ms);
    console.info("TURN relays", turnRank.map((r) => `${r.name} ${Math.round(r.ms)} ms`));
  });
}
// Relays come from three places: this page's own config, the call link ("&t=",
// set in RoomTalk's Admin, Call relays), and Messenger's answer when it opened
// this page. The link's copy is taken out of the address bar and kept for this
// tab only, so a copied address doesn't carry them.
addRelays(TURN_LIST);
(() => {
  const m = /&t=([A-Za-z0-9_-]{1,6000})(?=&|$)/.exec(location.hash);
  let list = null;
  try {
    if (m) {
      const b = m[1].replace(/-/g, "+").replace(/_/g, "/");
      list = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(b + "===".slice((b.length + 3) % 4)), (c) => c.charCodeAt(0))));
      history.replaceState(null, "", location.href.replace(m[0], ""));
      sessionStorage.setItem("rt-turn", JSON.stringify(list));
    } else list = JSON.parse(sessionStorage.getItem("rt-turn") || "null");
  } catch {
    list = null;
  }
  addRelays(list);
})();
const turnSoon = () => Promise.race([turnReady, new Promise((r) => setTimeout(r, 2500))]);
/** ICE servers for relay number i (past the last: STUN only). */
const iceFor = (i) => [...ICE, ...(turnRank[i] ? turnRank[i].servers : [])];
const $ = (id) => document.getElementById(id);
const enc = new TextEncoder();
const dec = new TextDecoder();

// ---- the call link: #r=<secret> -------------------------------------------------

const secret = (/(?:^#|&)r=([A-Za-z0-9_-]{16,64})/.exec(location.hash) || [])[1] || null;
// Messenger adds two things to the link it opens for you. "&w=<mark>" is your
// mark in this call: this page shows it to the other call pages, so one of them
// can tell its Messenger when you leave (yours may have no link to this tab).
// "&end=me" or "&end=all" makes this page a messenger instead of a call: it
// tells the call's own tab in this browser to hang up, for when Messenger
// can't reach that tab itself.
// "&p=1" marks a call between two people: when either leaves, it is over for both.
const mark = (/(?:^#|&)w=([a-z2-7]{6,16})(?:&|$)/.exec(location.hash) || [])[1] || "";
const pair = /(?:^#|&)p=1(?:&|$)/.test(location.hash);
// "&o=1" marks the link of the person calling: they hear a ringing tone until someone answers.
const outgoing = /(?:^#|&)o=1(?:&|$)/.test(location.hash);
let ringback = null;
function startRingback() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!outgoing || ringback || !AC) return;
  try {
    // The ordinary telephone ringing tone: 440 and 480 Hz together, two seconds on, four off.
    const ctx = new AC();
    const g = ctx.createGain();
    g.gain.value = 0;
    g.connect(ctx.destination);
    for (const f of [440, 480]) {
      const o = ctx.createOscillator();
      o.frequency.value = f;
      o.connect(g);
      o.start();
    }
    const t0 = ctx.currentTime + 0.4;
    for (let i = 0; i < 15; i++) {
      const t = t0 + i * 6;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.07, t + 0.03);
      g.gain.setValueAtTime(0.07, t + 2);
      g.gain.linearRampToValueAtTime(0, t + 2.03);
    }
    ringback = { ctx, timer: setTimeout(stopRingback, 90_000) };
  } catch {}
}
function stopRingback() {
  if (!ringback) return;
  clearTimeout(ringback.timer);
  ringback.ctx.close().catch(() => {});
  ringback = null;
}
const endMode = (/(?:^#|&)end=(me|all)(?:&|$)/.exec(location.hash) || [])[1] || "";
const messenger = endMode ? null : window.opener; // the Messenger tab that opened this call, if any
let MSG_ORIGIN = "*"; // learnt from Messenger's first reply
let messengerFailed = false;

const hex = (u8) => [...u8].map((b) => b.toString(16).padStart(2, "0")).join("");
const b64 = (u8) => {
  let s = "";
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  return btoa(s);
};
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
function randomId(bytes) {
  return b64(crypto.getRandomValues(new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** What Messenger and its room see (a hash), and the key only the people with the link have. */
const keys = secret
  ? (async () => {
      const tag = hex(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(`messenger-call/tag/${secret}`)))).slice(0, 24);
      const raw = await crypto.subtle.digest("SHA-256", enc.encode(`messenger-call/key/${secret}`));
      const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
      return { tag, key };
    })()
  : null;

async function pipe(bytes, stream) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
}
/** Compress, then encrypt: "iv.ciphertext" in base64. */
async function seal(obj) {
  const { key } = await keys;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const z = await pipe(enc.encode(JSON.stringify(obj)), new CompressionStream("deflate-raw"));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, z));
  return `${b64(iv)}.${b64(ct)}`;
}
async function unseal(s) {
  const { key } = await keys;
  const [iv, ct] = String(s).split(".");
  const z = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) }, key, unb64(ct)));
  return JSON.parse(dec.decode(await pipe(z, new DecompressionStream("deflate-raw"))));
}

// ---- state ------------------------------------------------------------------------

const me = { id: randomId(12), name: "", pic: "", stream: null, screen: null, joined: false };

/** A profile picture from Messenger or a peer: a small base64 image data: URL, or "". */
function cleanPic(v) {
  return typeof v === "string" && v.length <= 4000 && /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(v) ? v : "";
}
/** True while the call is too big for cameras: video stays off, sound goes on (see adaptVideo). */
let camsPaused = false;
/** peer id -> {pc, dc, name, tile, polite, makingOffer, ignoreOffer, open, send} */
const peers = new Map();
/** offer id -> {pc, dc, to, made} : our offers waiting for an answer */
const pending = new Map();
let helloTimer = 0;

function status(text) {
  $("status").textContent = text;
}
function countPeople() {
  sharePeople();
  void adaptVideo();
  const n = peers.size;
  if (n) return status(`In the call with ${n} other${n === 1 ? "" : "s"}`);
  const r = routes();
  if (r.messenger || r.up) status(`Waiting for others to join… ${r.line}`);
  else if (r.trying) status(`Connecting to the relays… ${r.line}`);
  else if (!r.total)
    status("Can't reach RoomTalk. Open this call from your RoomTalk page in Claude, and keep that page open.");
  else
    status(
      `Can't reach Messenger or any relay (${r.total} tried), so nobody can reach you. A firewall, VPN, antivirus or browser extension may be blocking them. Still retrying.`,
    );
}
/** Which routes to the others work right now. */
function routes() {
  const list = [...(RELAYS.length ? [relay] : []), ...brokers];
  const up = list.filter((x) => x.up).length;
  const trying = list.some((x) => !x.up && !x.failed);
  const viaMessenger = !!messenger && !messenger.closed && !messengerFailed;
  const total = list.length;
  const line = total ? `(${viaMessenger ? "Messenger and " : ""}${up} of ${total} relays connected)` : "";
  return { messenger: viaMessenger, up, trying, total, line };
}
function showRoutes() {
  if (me.joined) countPeople();
  else if (!messenger || messengerFailed) {
    const r = routes();
    $("lobbyNote").textContent = !r.total
      ? "This call was opened outside RoomTalk, so it can't connect. Open it from your RoomTalk page in Claude, in the same browser."
      : r.up
      ? `Opened outside Messenger, so this call connects through public relays: ${r.up} of ${r.total} reachable.`
      : r.trying
        ? "Opened outside Messenger, so this call connects through public relays. Connecting to them…"
        : `Opened outside Messenger, and none of the ${r.total} public relays can be reached from this browser. A firewall, VPN, antivirus or browser extension may be blocking them.`;
  }
}

// ---- talking to Messenger -----------------------------------------------------------

function toMessenger(msg) {
  if (!messenger || messenger.closed) return false;
  messenger.postMessage(msg, MSG_ORIGIN);
  return true;
}

async function signal(obj) {
  const data = await seal({ ...obj, from: me.id });
  if (data.length > MAX_SIGNAL) return console.warn("setup message too large", data.length);
  seen.add(data);
  await toMessengerSignal(data);
  relaySend(data, obj.to);
  for (const b of brokers) mqttSend(b, data);
  // Also hand it to the people we're connected to; they pass it on once.
  spread(data, 1, null);
  if (peers.size === 0) countPeople();
}

async function toMessengerSignal(data) {
  return toMessenger({ mc: "signal", tag: (await keys).tag, data });
}

/** Setup messages already handled, so passed-on copies are handled once. */
const seen = new Set();
function spread(data, hop, except) {
  for (const [id, p] of peers) if (id !== except && p.open) p.send({ fwd: data, hop });
}

/** A setup message from Messenger (hop 0) or passed on by someone in the call. */
async function incoming(data, hop, fromPeer, relayPeer) {
  if (typeof data !== "string" || data.length > MAX_SIGNAL) return;
  const again = seen.has(data);
  // A copy that came through the relay still teaches us the sender's relay id.
  if (again && !relayPeer) return;
  seen.add(data);
  if (seen.size > 500) seen.delete(seen.values().next().value);
  let s;
  try {
    s = await unseal(data); // fails for anything not made with this call's key
  } catch {
    return;
  }
  if (relayPeer && typeof s.from === "string" && s.from !== me.id) {
    relayPeers.set(s.from, relayPeer);
    if (relayPeers.size > 50) relayPeers.delete(relayPeers.keys().next().value);
  }
  if (again) return;
  // Pass it on one step, so people whose Messenger is closed still hear newcomers.
  if (hop === 0) spread(data, 2, null);
  else if (hop === 1) {
    void toMessengerSignal(data);
    spread(data, 2, fromPeer);
  }
  void onSignal(s);
}

window.addEventListener("message", (e) => {
  if (e.source !== messenger || !e.data || typeof e.data !== "object") return;
  const m = e.data;
  if (m.mc === "ready") {
    MSG_ORIGIN = e.origin;
    // Messenger knows who you are; a name typed here earlier is only a fallback.
    if (typeof m.name === "string" && m.name && !me.joined) $("name").value = m.name.slice(0, 40);
    if (!me.joined) me.pic = cleanPic(m.pic);
    addRelays(m.turn);
  } else if (m.mc === "error") {
    // Messenger can't carry it (for example at Commenter access); the relays still do.
    messengerFailed = true;
    showRoutes();
  } else if (m.mc === "signal") {
    void incoming(m.data, 0, null);
  } else if (m.mc === "end") {
    // End call was pressed in Messenger.
    endHere(m.all === true, "");
  }
});

let leftAt = 0; // when this tab last left the call

/** Leave because Messenger said so; "all" first tells the other call pages to hang up too. */
function endHere(all, why) {
  if (!me.joined) return;
  if (!all) return leaveCall(false, why);
  for (const p of peers.values()) p.send({ end: "all" });
  // Give that a moment to go out before the connections close.
  setTimeout(() => leaveCall(false, why), 300);
}

// Tabs of this page in one browser can talk to each other: the page opened by
// Messenger's End call link reaches the call's tab this way.
const sameBrowser = keys && typeof BroadcastChannel === "function" ? keys.then(({ tag }) => new BroadcastChannel(`messenger-call/${tag}`)) : null;
if (sameBrowser && !endMode)
  void sameBrowser.then((bc) => {
    bc.onmessage = (e) => {
      const d = e.data;
      if (!d || (d.end !== "me" && d.end !== "all")) return;
      // Also answer when this tab left a moment ago: the other side may have hung up first.
      if (!me.joined && Date.now() - leftAt > 30_000) return;
      bc.postMessage({ ended: true });
      endHere(d.end === "all", "");
    };
  });

/** Tell Messenger that someone's call page has gone, unless they come back shortly (a dropped connection). */
function reportGone(w, wait) {
  setTimeout(async () => {
    if (!me.joined) return;
    for (const q of peers.values()) if (q.w === w) return;
    toMessenger({ mc: "gone", tag: (await keys).tag, w });
  }, wait);
}

async function onSignal(s) {
  if (!me.joined || typeof s.from !== "string" || s.from === me.id) return;
  if (s.to && s.to !== me.id) return;
  const from = s.from;
  try {
    if (s.t === "hello") {
      // Someone new: tell them we're here; the one with the lower id makes the offer.
      void signal({ t: "here", to: from });
      void maybeOffer(from);
    } else if (s.t === "here") {
      void maybeOffer(from);
    } else if (s.t === "offer" && typeof s.sdp === "string") {
      if (peers.has(from) || peers.size >= MAX_PEERS) return;
      const sdp = await answerOffer(from, s.sdp);
      void signal({ t: "answer", to: from, id: s.id, sdp });
    } else if (s.t === "answer" && typeof s.sdp === "string") {
      await takeAnswer(s.id, from, s.sdp);
    }
  } catch (err) {
    console.warn("setup failed", err);
  }
}

async function maybeOffer(to) {
  if (me.id > to || peers.has(to) || peers.size >= MAX_PEERS) return;
  for (const o of pending.values()) if (o.to === to) return;
  const o = await makeOffer(to);
  void signal({ t: "offer", to, id: o.id, sdp: o.sdp });
}

function sayHello() {
  void signal({ t: "hello" });
  // Repeat while alone, in case a message was lost or nobody had joined yet.
  clearInterval(helloTimer);
  let n = 0;
  helloTimer = setInterval(() => {
    if (!me.joined || peers.size > 0 || ++n > 40) return;
    for (const [id, o] of pending) if (Date.now() - o.made > OFFER_TIMEOUT) dropPending(id);
    void signal({ t: "hello" });
  }, 15_000);
}

try {
  $("name").value = localStorage.getItem("call.name") || "";
} catch {}

// ---- the public relay -------------------------------------------------------------

const relay = { name: "tracker", ws: null, up: false, failed: !RELAYS.length, why: "", started: false, ih: "", peer: "-MC0001-" + randomId(9), queue: [], tries: 0, retryT: 0, stop: false };
/** Someone's call id -> their relay id, learnt from sealed messages that came through the relay. */
const relayPeers = new Map();

function relayStart() {
  if (!RELAYS.length || !keys || relay.ws) return;
  relay.stop = false;
  clearTimeout(relay.retryT);
  relay.retryT = 0;
  let ws;
  try {
    ws = new WebSocket(RELAYS[relay.tries % RELAYS.length]);
  } catch {
    return relayRetry();
  }
  relay.ws = ws;
  ws.onopen = async () => {
    relay.ih = (await keys).tag.slice(0, 20);
    relay.up = true;
    relay.failed = false;
    relay.tries = 0;
    if (me.joined) relayJoin();
    showRoutes();
  };
  ws.onmessage = (e) => {
    let m;
    try {
      m = JSON.parse(e.data);
    } catch {
      return;
    }
    if (!m || typeof m !== "object" || m.info_hash !== relay.ih) return;
    if (m["failure reason"]) {
      relay.why = String(m["failure reason"]).slice(0, 100);
      console.warn("relay refused", relay.why);
    }
    const data = (m.offer && m.offer.sdp) || (m.answer && m.answer.sdp);
    if (typeof data === "string" && typeof m.peer_id === "string" && m.peer_id.length <= 40 && m.peer_id !== relay.peer)
      void incoming(data, 0, null, m.peer_id);
  };
  ws.onerror = () => {};
  ws.onclose = (e) => {
    relay.ws = null;
    if (!relay.up) relay.failed = true;
    relay.why = relay.why || `closed (${e.code})`;
    relay.up = relay.started = false;
    if (!relay.stop) relayRetry();
    showRoutes();
  };
}
function relayRetry() {
  relay.tries++;
  clearTimeout(relay.retryT);
  relay.retryT = setTimeout(() => {
    relay.retryT = 0;
    relayStart();
  }, Math.min(30_000, 1000 * 2 ** Math.min(relay.tries, 5)));
}
function announce(extra) {
  if (!relay.up || !relay.ws || relay.ws.readyState !== WebSocket.OPEN) return false;
  relay.ws.send(JSON.stringify({ action: "announce", info_hash: relay.ih, peer_id: relay.peer, numwant: 0, uploaded: 0, downloaded: 0, left: 0, ...extra }));
  return true;
}
/** Join the relay's list for this call, then send what waited for it. */
function relayJoin() {
  if (relay.started || !announce({ event: "started", offers: [] })) return;
  relay.started = true;
  for (const m of relay.queue.splice(0)) announce(m);
}
/** A sealed setup message to someone (when we know their relay id) or to everyone. */
function relaySend(data, to) {
  if (!RELAYS.length) return;
  const m =
    to && relayPeers.has(to)
      ? { to_peer_id: relayPeers.get(to), answer: { type: "answer", sdp: data }, offer_id: randomId(15) }
      : // The tracker gives each offer to one browser on its list, so send one copy per possible person.
        { numwant: MAX_PEERS, offers: Array.from({ length: MAX_PEERS }, () => ({ offer: { type: "offer", sdp: data }, offer_id: randomId(15) })) };
  if (relay.started) announce(m);
  else {
    relay.queue.push(m);
    if (relay.queue.length > 20) relay.queue.shift();
    relayStart();
  }
}
function relayLeave() {
  if (relay.started) announce({ event: "stopped" });
  relay.stop = true;
  relay.started = false;
  relay.queue.length = 0;
  clearTimeout(relay.retryT);
  relay.retryT = 0;
  if (relay.ws) relay.ws.close();
}

// ---- public MQTT brokers --------------------------------------------------------
// A tiny MQTT 3.1.1 client over WebSocket: connect, subscribe to this call's
// topic, publish sealed setup to it (at most once), and ping to stay connected.
// Everyone on the topic gets every message, ours included; copies are dropped.

const brokers = BROKERS.map((url) => ({ name: url, url, ws: null, up: false, failed: false, why: "", queue: [], tries: 0, retryT: 0, pingT: 0, buf: new Uint8Array(0) }));
let mqttTopic = "";

function mqttStr(str) {
  const b = enc.encode(str);
  return [b.length >> 8, b.length & 255, ...b];
}
function mqttPacket(type, body) {
  const len = [];
  let n = body.length;
  do {
    let d = n % 128;
    n = Math.floor(n / 128);
    if (n > 0) d |= 128;
    len.push(d);
  } while (n > 0);
  const out = new Uint8Array(1 + len.length + body.length);
  out[0] = type;
  out.set(len, 1);
  out.set(body, 1 + len.length);
  return out;
}
function mqttStart(b) {
  if (!keys || b.ws || b.stop) return;
  clearTimeout(b.retryT);
  b.retryT = 0;
  let ws;
  try {
    ws = new WebSocket(b.url, "mqtt");
  } catch {
    b.failed = true;
    b.why = "refused";
    return mqttRetry(b);
  }
  ws.binaryType = "arraybuffer";
  b.ws = ws;
  b.buf = new Uint8Array(0);
  ws.onopen = async () => {
    mqttTopic = mqttTopic || `messenger-call/${(await keys).tag}`;
    const id = "mc" + randomId(9).replace(/[^A-Za-z0-9]/g, "x");
    // CONNECT: "MQTT", level 4, clean session, keepalive 60 s, client id.
    ws.send(mqttPacket(0x10, new Uint8Array([...mqttStr("MQTT"), 4, 2, 0, 60, ...mqttStr(id)])));
  };
  ws.onmessage = (e) => {
    if (!(e.data instanceof ArrayBuffer)) return;
    const add = new Uint8Array(e.data);
    const all = new Uint8Array(b.buf.length + add.length);
    all.set(b.buf);
    all.set(add, b.buf.length);
    b.buf = all;
    mqttRead(b);
  };
  ws.onerror = () => {};
  ws.onclose = (e) => {
    b.ws = null;
    if (!b.up) b.failed = true;
    b.why = b.why || `closed (${e.code})`;
    b.up = false;
    clearInterval(b.pingT);
    if (!b.stop) mqttRetry(b);
    showRoutes();
  };
}
function mqttRead(b) {
  for (;;) {
    const buf = b.buf;
    if (buf.length < 2) return;
    let len = 0;
    let mul = 1;
    let i = 1;
    for (; i < 5; i++) {
      if (i >= buf.length) return;
      len += (buf[i] & 127) * mul;
      mul *= 128;
      if (!(buf[i] & 128)) break;
    }
    const start = i + 1;
    if (len > 65536) return b.ws && b.ws.close();
    if (buf.length < start + len) return;
    const type = buf[0] >> 4;
    const body = buf.subarray(start, start + len);
    b.buf = buf.slice(start + len);
    if (type === 2) {
      // CONNACK
      if (body[1] !== 0) {
        b.why = `refused (${body[1]})`;
        b.ws.close();
        return;
      }
      // SUBSCRIBE to the call's topic, packet id 1, QoS 0.
      b.ws.send(mqttPacket(0x82, new Uint8Array([0, 1, ...mqttStr(mqttTopic), 0])));
    } else if (type === 9) {
      // SUBACK
      b.up = true;
      b.failed = false;
      b.why = "";
      b.tries = 0;
      clearInterval(b.pingT);
      b.pingT = setInterval(() => b.ws && b.ws.readyState === WebSocket.OPEN && b.ws.send(new Uint8Array([0xc0, 0])), 30_000);
      for (const d of b.queue.splice(0)) mqttSend(b, d);
      showRoutes();
    } else if (type === 3) {
      // PUBLISH (QoS 0): topic, then the payload.
      const tl = (body[0] << 8) | body[1];
      const topic = dec.decode(body.subarray(2, 2 + tl));
      const qos = (buf[0] >> 1) & 3;
      const payload = dec.decode(body.subarray(2 + tl + (qos ? 2 : 0)));
      if (topic === mqttTopic) void incoming(payload, 0, null);
    }
  }
}
function mqttSend(b, data) {
  if (!b.up || !b.ws || b.ws.readyState !== WebSocket.OPEN) {
    b.queue.push(data);
    if (b.queue.length > 20) b.queue.shift();
    return;
  }
  b.ws.send(mqttPacket(0x30, new Uint8Array([...mqttStr(mqttTopic), ...enc.encode(data)])));
}
function mqttRetry(b) {
  b.tries++;
  clearTimeout(b.retryT);
  b.retryT = setTimeout(() => {
    b.retryT = 0;
    mqttStart(b);
  }, Math.min(30_000, 1000 * 2 ** Math.min(b.tries, 5)));
}
function relaysStart() {
  relayStart();
  for (const b of brokers) {
    b.stop = false;
    mqttStart(b);
  }
}
function relaysLeave() {
  relayLeave();
  for (const b of brokers) {
    b.stop = true;
    b.queue.length = 0;
    clearTimeout(b.retryT);
    clearInterval(b.pingT);
    if (b.ws) b.ws.close();
    b.up = false;
  }
}
// Stay on the relay's list (it forgets browsers after about two minutes).
setInterval(() => {
  if (me.joined && relay.started) announce({});
}, 60_000);

if (secret && endMode) {
  // Opened by Messenger's End call link: pass it to the call's tab in this browser, then get out of the way.
  for (const el of $("lobby").children) el.hidden = true;
  const h = document.createElement("h1");
  const note = document.createElement("p");
  note.className = "muted";
  h.textContent = "Ending the call…";
  $("lobby").append(h, note);
  status("Ending the call");
  const done = (found) => {
    h.textContent = found ? "Call ended" : "This call isn't open in this browser";
    note.textContent = found
      ? endMode === "all"
        ? "The call was ended for everyone. You can close this tab."
        : "You left the call. You can close this tab."
      : "Messenger has marked it as ended. If the call is open in another browser, end it there. You can close this tab.";
    status(found ? "Call ended" : "Not in a call here");
    // Closes when the browser allows it (a tab opened from a Messenger tab); otherwise it stays for you to close.
    setTimeout(() => window.close(), found ? 1200 : 4000);
  };
  if (!sameBrowser) done(false);
  else
    void sameBrowser.then((bc) => {
      let found = false;
      bc.onmessage = (e) => {
        if (e.data && e.data.ended) found = true;
      };
      bc.postMessage({ end: endMode });
      setTimeout(() => done(found), 1000);
    });
} else if (!secret) {
  $("join").disabled = true;
  $("lobbyErr").textContent = "This isn't a call link.";
} else if (!messenger && !RELAYS.length && !BROKERS.length) {
  $("join").disabled = true;
  $("lobbyErr").textContent = "Open this call from Messenger: press Join call under the call's message. Messenger connects you to the others.";
} else {
  if (messenger) void keys.then(({ tag }) => toMessenger({ mc: "ready", tag }));
  relaysStart(); // connect early; you go on the tracker's list for this call when you press Join
  showRoutes();
}

// ---- tiles ------------------------------------------------------------------------

function tile(id, name, mine) {
  const el = document.createElement("div");
  el.className = "tile" + (mine ? " me" : "");
  el.dataset.peer = id;
  const v = document.createElement("video");
  v.autoplay = true;
  v.playsInline = true;
  if (mine) v.muted = true;
  const label = document.createElement("span");
  label.className = "label";
  label.textContent = mine ? `${name} (you)` : name;
  const st = document.createElement("div");
  st.className = "state";
  // Their profile picture, shown while their camera is off.
  const pic = document.createElement("img");
  pic.className = "pic";
  pic.alt = "";
  pic.hidden = true;
  el.append(v, pic, st, label);
  $("tiles").append(el);
  const t = { el, video: v, state: st, label, pic };
  if (mine) setTilePic(t, me.pic);
  return t;
}

function setTilePic(t, src) {
  const clean = cleanPic(src);
  if (clean) t.pic.src = clean;
  else t.pic.removeAttribute("src");
  t.pic.hidden = !clean;
  t.el.classList.toggle("has-pic", !!clean);
}

/** Whether a tile shows a camera; when not, its picture shows. */
function setCamOn(el, on) {
  el.classList.toggle("cam-on", !!on);
}

function showVideoState(p) {
  if (!p.open && !p.remote.getTracks().length) return;
  const v = p.remote.getVideoTracks().find((t) => t.readyState === "live" && !t.muted);
  const a = p.remote.getAudioTracks().find((t) => t.readyState === "live" && !t.muted);
  p.tile.state.textContent = p.blocked ? "Click to hear them" : v ? "" : a ? "Camera off" : p.open ? "Camera and microphone off" : "Connecting…";
  setCamOn(p.tile.el, !!v);
}

/** Start their sound and video; a browser that wants a click first gets one on the tile. */
async function playTile(p) {
  try {
    await p.tile.video.play();
    p.blocked = false;
  } catch (err) {
    p.blocked = err && err.name === "NotAllowedError";
  }
  showVideoState(p);
}

// ---- connecting: one data channel per person, set up without trickle ---------------

/** Wait until the browser has gathered its network candidates, so one message carries everything. */
function gathered(pc, ms = 4000) {
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((res) => {
    const t = setTimeout(res, ms);
    pc.addEventListener("icegatheringstatechange", () => {
      if (pc.iceGatheringState === "complete") {
        clearTimeout(t);
        res();
      }
    });
  });
}

// Sound and video go in the first offer and answer, so they start with the
// connection itself and need no second round over the data channel.
/** The track we send: video pauses while the call is too big for cameras (see adaptVideo). */
const camTrack = () => (me.screen && me.screen.getVideoTracks()[0]) || (me.stream && me.stream.getVideoTracks()[0]) || null;
const myTrack = (kind) => (kind === "video" ? (camsPaused ? null : camTrack()) : (me.stream && me.stream.getAudioTracks()[0]) || null);
const transceiverOf = (pc, kind) => pc.getTransceivers().find((t) => t.receiver.track && t.receiver.track.kind === kind && t.currentDirection !== "stopped");

async function makeOffer(to) {
  await turnSoon();
  const pc = new RTCPeerConnection(routeConfig(to));
  const dc = pc.createDataChannel("call");
  for (const kind of ["audio", "video"]) pc.addTransceiver(myTrack(kind) || kind, { direction: "sendrecv", streams: me.stream ? [me.stream] : [] });
  await pc.setLocalDescription(await pc.createOffer());
  await gathered(pc);
  const id = randomId(9);
  pending.set(id, { pc, dc, to, made: Date.now() });
  return { id, sdp: pc.localDescription.sdp };
}

function dropPending(id) {
  const o = pending.get(id);
  if (!o) return;
  pending.delete(id);
  if (!peers.has(o.to) || peers.get(o.to).pc !== o.pc) o.pc.close();
}

async function answerOffer(from, sdp) {
  await turnSoon();
  const pc = new RTCPeerConnection(routeConfig(from));
  const got = new Promise((res) => (pc.ondatachannel = (e) => res(e.channel)));
  await pc.setRemoteDescription({ type: "offer", sdp });
  for (const kind of ["audio", "video"]) {
    const t = transceiverOf(pc, kind);
    if (!t) continue; // an older call page: its offer has no sound or video yet; they follow over the data channel
    t.direction = "sendrecv";
    await t.sender.replaceTrack(myTrack(kind)).catch(() => {});
    if (me.stream && t.sender.setStreams) t.sender.setStreams(me.stream);
  }
  await pc.setLocalDescription(await pc.createAnswer());
  await gathered(pc);
  adopt(from, pc, null);
  got.then((dc) => attachChannel(from, pc, dc));
  return pc.localDescription.sdp;
}

async function takeAnswer(offerId, from, sdp) {
  const o = pending.get(offerId);
  if (!o || o.to !== from) return;
  pending.delete(offerId);
  await o.pc.setRemoteDescription({ type: "answer", sdp });
  adopt(from, o.pc, o.dc);
}

function adopt(id, pc, dc) {
  if (peers.has(id) || peers.size >= MAX_PEERS) return void pc.close();
  const p = { pc, dc: null, name: "…", tile: tile(id, "…", false), polite: me.id > id, makingOffer: false, ignoreOffer: false, open: false, send: () => {}, turnAt: (route.get(id) || {}).turnAt || 0, relayOnly: !!(route.get(id) || {}).relayOnly, lastSwitch: 0, bad: 0, people: 0, q: null };
  peers.set(id, p);
  p.tile.state.textContent = "Connecting…";
  // Every track they send goes into one stream for their tile, whatever stream they sent it in.
  p.remote = new MediaStream();
  p.tile.video.srcObject = p.remote;
  p.tile.el.addEventListener("click", () => void playTile(p));
  const take = (t) => {
    for (const old of p.remote.getTracks()) if (old.kind === t.kind && old !== t) p.remote.removeTrack(old);
    if (!p.remote.getTracks().includes(t)) p.remote.addTrack(t);
    t.onmute = t.onunmute = t.onended = () => showVideoState(p);
    showVideoState(p);
    void playTile(p);
  };
  pc.ontrack = (e) => take(e.track);
  // Tracks from the first offer or answer arrived before this peer existed.
  for (const t of pc.getTransceivers()) if (t.receiver.track && /recv/.test(t.currentDirection || "")) take(t.receiver.track);
  pc.onicecandidate = (e) => {
    if (e.candidate) p.send({ candidate: e.candidate });
  };
  pc.onconnectionstatechange = () => {
    const s = pc.connectionState;
    // A failed connection can't carry a restart, so the next try with this person uses the next relay.
    if (s === "failed" && p.open && nextRoute(p)) route.set(id, { turnAt: p.turnAt, relayOnly: p.relayOnly });
    if (s === "failed") {
      p.tile.state.textContent = "Couldn't connect directly. A firewall may be blocking it; that network needs a relay (TURN) server.";
    }
    if (s === "closed" || (s === "failed" && p.open)) dropPeer(id, true);
  };
  pc.onnegotiationneeded = async () => {
    if (!p.open) return;
    try {
      p.makingOffer = true;
      await pc.setLocalDescription();
      p.send({ description: pc.localDescription });
    } catch (err) {
      console.warn("offer failed", err);
    } finally {
      p.makingOffer = false;
    }
  };
  // Give up on someone who never connects, so they can try again.
  setTimeout(() => {
    if (peers.get(id) === p && !p.open) dropPeer(id, true);
  }, OFFER_TIMEOUT);
  if (dc) attachChannel(id, pc, dc);
  countPeople();
}

function attachChannel(id, pc, dc) {
  const p = peers.get(id);
  if (!p || p.pc !== pc) return;
  p.dc = dc;
  p.send = (data) => {
    if (dc.readyState === "open") dc.send(JSON.stringify(data));
  };
  const start = () => {
    if (p.open) return;
    p.open = true;
    stopRingback();
    p.send(me.pic ? { hello: me.name, w: mark, pic: me.pic } : { hello: me.name, w: mark });
    // Tracks the first offer didn't carry (an older call page on the other side) go now, over the data channel.
    for (const kind of ["audio", "video"]) {
      const t = myTrack(kind);
      if (t && !pc.getSenders().some((x) => x.track === t)) pc.addTrack(t, me.stream || new MediaStream([t]));
    }
    showVideoState(p);
    countPeople();
  };
  dc.onopen = start;
  if (dc.readyState === "open") start();
  dc.onclose = () => dropPeer(id, true);
  dc.onmessage = (e) => {
    let data;
    try {
      data = JSON.parse(e.data);
    } catch {
      return;
    }
    void onDirect(id, p, data);
  };
}

async function onDirect(id, p, data) {
  const pc = p.pc;
  if (typeof data.people === "number") {
    // How many people they see in the call: everyone pauses cameras at the same size.
    p.people = Math.max(0, Math.min(64, Math.floor(data.people)));
    return void adaptVideo();
  }
  if (typeof data.hello === "string") {
    p.name = data.hello.slice(0, 40) || "Guest";
    p.tile.label.textContent = p.name;
    setTilePic(p.tile, data.pic);
    if (typeof data.w === "string" && /^[a-z2-7]{6,16}$/.test(data.w)) p.w = data.w;
    return;
  }
  if (data.bye) {
    dropPeer(id, true, true);
    // Between two people the call ends when the other leaves. A group call carries on: others may still join.
    if (pair && me.joined && peers.size === 0) leaveCall(false, `${p.name} left, so the call ended`);
    return;
  }
  // Someone ended the call for everyone.
  if (data.end === "all") return void (me.joined && leaveCall(false, `${p.name} ended the call`));
  if (typeof data.fwd === "string") return void incoming(data.fwd, data.hop === 1 ? 1 : 2, id);
  try {
    if (data.description) {
      const d = data.description;
      const collision = d.type === "offer" && (p.makingOffer || pc.signalingState !== "stable");
      p.ignoreOffer = !p.polite && collision;
      if (p.ignoreOffer) return;
      await pc.setRemoteDescription(d);
      if (d.type === "offer") {
        await pc.setLocalDescription();
        p.send({ description: pc.localDescription });
      }
    } else if (data.candidate) {
      try {
        await pc.addIceCandidate(data.candidate);
      } catch (err) {
        if (!p.ignoreOffer) console.warn("candidate failed", err);
      }
    }
  } catch (err) {
    console.warn("negotiation failed", err);
  }
}

function dropPeer(id, quiet, saidBye) {
  const p = peers.get(id);
  if (!p) return;
  peers.delete(id);
  if (me.joined && p.w && p.open) reportGone(p.w, saidBye ? 0 : 20_000);
  // If the last other person dropped off without a word and doesn't come back, the call is over.
  if (pair && me.joined && p.open && !saidBye)
    setTimeout(() => me.joined && peers.size === 0 && leaveCall(false, "The other person left, so the call ended"), 25_000);
  if (!quiet) p.send({ bye: true });
  p.pc.close();
  p.tile.el.remove();
  if (me.joined) countPeople();
}

// ---- quality: relay switching and video size ---------------------------------------

/**
 * Move a connection to the next relay: first force the fastest relay (when the
 * direct path is poor), then each next relay, then back to STUN only. Returns
 * whether it tried something.
 */
/** Per person: the route the next connection starts on, after one failed. */
const route = new Map();
const routeConfig = (id) => {
  const r = route.get(id) || { turnAt: 0, relayOnly: false };
  return { iceServers: iceFor(r.turnAt), iceTransportPolicy: r.relayOnly && r.turnAt < turnRank.length ? "relay" : "all" };
};
/** Step p to its next route. Order: STUN plus the fastest relay, the fastest relay only, each next relay only, then STUN only. */
function nextRoute(p) {
  if (!turnRank.length || p.turnAt >= turnRank.length) return false;
  if (!p.relayOnly) p.relayOnly = true;
  else p.turnAt++;
  if (p.turnAt >= turnRank.length) p.relayOnly = false; // every relay tried: STUN only
  return true;
}
function switchRelay(p) {
  if (Date.now() - p.lastSwitch < 15_000 || !nextRoute(p)) return false;
  p.lastSwitch = Date.now();
  const via = p.turnAt < turnRank.length ? `relay ${turnRank[p.turnAt].name}` : "STUN only";
  console.info(`poor connection to ${p.name}: trying ${via}`);
  try {
    p.pc.setConfiguration({ ...p.pc.getConfiguration(), iceServers: iceFor(p.turnAt), iceTransportPolicy: p.relayOnly ? "relay" : "all" });
    p.pc.restartIce();
  } catch (err) {
    console.warn("relay switch failed", err);
    return false;
  }
  return true;
}

let sharedPeople = 0;
function sharePeople() {
  const n = peers.size + 1;
  if (n === sharedPeople) return;
  sharedPeople = n;
  for (const p of peers.values()) if (p.open) p.send({ people: n });
}
/** The size of the call: what we see, or more if someone else sees more people. */
function peopleCount() {
  let n = peers.size + 1;
  for (const p of peers.values()) if (p.open && p.people > n) n = p.people;
  return n;
}

// Each person sends their video to every other person, so the bigger the call,
// the less each copy may use. Above VIDEO_MAX_PEOPLE cameras pause and sound stays.
const TIERS = [
  // Cameras film at up to 1280x720; each copy is sent at most `height` tall.
  { upTo: 2, bitrate: 1_800_000, height: 720, fps: 30 },
  { upTo: 4, bitrate: 600_000, height: 360, fps: 24 },
  { upTo: VIDEO_MAX_PEOPLE, bitrate: 300_000, height: 240, fps: 15 },
];
let adapting = false;
const videoSender = (pc) => {
  const t = transceiverOf(pc, "video");
  return (t && t.sender) || pc.getSenders().find((x) => x.track && x.track.kind === "video") || null;
};
async function adaptVideo() {
  if (!me.joined || adapting) return;
  adapting = true;
  try {
    const n = peopleCount();
    const pause = n > VIDEO_MAX_PEOPLE;
    if (pause !== camsPaused) {
      camsPaused = pause;
      await swapVideo(myTrack("video"));
      const mine = document.querySelector(".tile.me .state");
      if (mine) mine.textContent = pause ? "Camera paused" : me.stream ? "" : "No camera or microphone";
    }
    const tier = TIERS.find((t) => n <= t.upTo) || TIERS[TIERS.length - 1];
    let slow = false;
    for (const p of peers.values()) {
      if (!p.open) continue;
      const s = videoSender(p.pc);
      if (!s || !s.track) continue;
      const cap = p.q && p.q.avail ? Math.max(120_000, Math.floor(p.q.avail * 0.85)) : tier.bitrate;
      if (cap < tier.bitrate) slow = true;
      const bitrate = Math.min(tier.bitrate, cap);
      const tall = (s.track.getSettings && s.track.getSettings().height) || tier.height;
      const scale = Math.max(1, Math.round((tall / tier.height) * 100) / 100);
      const params = s.getParameters();
      if (!params.encodings || !params.encodings.length) params.encodings = [{}];
      const e = params.encodings[0];
      // Change only on a real difference (bitrate by more than a tenth), so the encoder isn't reset every few seconds.
      if (Math.abs((e.maxBitrate || 0) - bitrate) < bitrate * 0.1 && e.scaleResolutionDownBy === scale && e.maxFramerate === tier.fps) continue;
      e.maxBitrate = bitrate;
      e.scaleResolutionDownBy = scale;
      e.maxFramerate = tier.fps;
      await s.setParameters(params).catch(() => {});
    }
    notice(
      pause
        ? `${n} people are in the call, more than ${VIDEO_MAX_PEOPLE}, so everyone's camera is paused to keep the sound clear. Cameras come back when ${VIDEO_MAX_PEOPLE} or fewer are left.`
        : slow
          ? "Your connection is slow, so your video goes out at lower quality."
          : n > 2
            ? `Video quality is lowered for a call of ${n} people, so it stays smooth.`
            : "",
    );
  } finally {
    adapting = false;
  }
}
function notice(text) {
  const el = $("notice");
  if (!el || el.textContent === text) return;
  el.textContent = text;
  el.hidden = !text;
}

// Every few seconds: how each connection is doing, and whether to change relay or video size.
setInterval(async () => {
  if (!me.joined) return;
  for (const p of peers.values()) {
    if (!p.open) continue;
    let st;
    try {
      st = await p.pc.getStats();
    } catch {
      continue;
    }
    let pair = null;
    let lost = 0;
    let got = 0;
    st.forEach((r) => {
      if (r.type === "transport" && r.selectedCandidatePairId) pair = st.get(r.selectedCandidatePairId);
      if (r.type === "inbound-rtp") {
        lost += r.packetsLost || 0;
        got += r.packetsReceived || 0;
      }
    });
    if (!pair) st.forEach((r) => r.type === "candidate-pair" && r.nominated && r.state === "succeeded" && (pair = r));
    const prev = p.q || { lost: 0, got: 0 };
    const dl = Math.max(0, lost - prev.lost);
    const dg = Math.max(0, got - prev.got);
    const loss = dl + dg > 50 ? dl / (dl + dg) : 0;
    const rtt = (pair && pair.currentRoundTripTime) || 0;
    const local = pair && st.get(pair.localCandidateId);
    p.q = { lost, got, rtt, loss, avail: (pair && pair.availableOutgoingBitrate) || 0, relay: !!(local && local.candidateType === "relay") };
    p.bad = rtt > 0.4 || loss > 0.08 ? p.bad + 1 : 0;
    // One side changes the route, so the two don't both restart at once.
    if (p.bad >= 3 && !p.polite) {
      p.bad = 0;
      switchRelay(p);
    }
  }
  void adaptVideo();
}, 4000);

// ---- media ------------------------------------------------------------------------

async function getMedia(video, audio) {
  if (!video && !audio) return null;
  try {
    return await navigator.mediaDevices.getUserMedia({ audio, video: video ? { width: { ideal: 1280 }, height: { ideal: 720 } } : false });
  } catch (err) {
    if (video && audio) {
      try {
        const s = await navigator.mediaDevices.getUserMedia({ audio: true });
        $("lobbyErr").textContent = "Camera unavailable; joining with sound only.";
        return s;
      } catch {}
    }
    $("lobbyErr").textContent = `No camera or microphone (${err.name}). You can still see and hear the others.`;
    return null;
  }
}

/** My live track of this kind, if the browser gave me one (an unplugged device ends it). */
const liveTrack = (kind) => (me.stream ? (kind === "audio" ? me.stream.getAudioTracks() : me.stream.getVideoTracks()) : []).find((t) => t.readyState === "live") || null;

/** Show the Mute and Camera buttons as they are: on only when that track is live and enabled. */
function showMediaButtons() {
  const a = liveTrack("audio");
  const v = liveTrack("video");
  const mic = !!(a && a.enabled);
  const cam = !!(v && v.enabled);
  $("mic").setAttribute("aria-pressed", String(mic));
  $("mic").textContent = mic ? "🎙 Mute" : "🔇 Unmute";
  $("cam").setAttribute("aria-pressed", String(cam));
  const mine = document.querySelector(".tile.me");
  if (mine) setCamOn(mine, cam || !!me.screen);
  $("cam").textContent = cam ? "📷 Camera off" : "📷 Camera on";
}

/**
 * A microphone or camera that was off when you joined (or failed then) has no track yet,
 * so turning it on asks the browser for one now and sends it to everyone. Each call
 * already has a slot for sound and video from the first offer, so the new track goes
 * straight into it with no second round of negotiation.
 */
async function addMyTrack(kind) {
  let s;
  try {
    s = await navigator.mediaDevices.getUserMedia(kind === "audio" ? { audio: true } : { video: { width: { ideal: 1280 }, height: { ideal: 720 } } });
  } catch (err) {
    status(kind === "audio" ? `Couldn't turn on your microphone (${err.name}).` : `Couldn't turn on your camera (${err.name}).`);
    return false;
  }
  const track = kind === "audio" ? s.getAudioTracks()[0] : s.getVideoTracks()[0];
  if (!track) return false;
  if (!me.joined) {
    track.stop();
    return false;
  }
  if (!me.stream) me.stream = new MediaStream();
  for (const old of kind === "audio" ? me.stream.getAudioTracks() : me.stream.getVideoTracks()) {
    me.stream.removeTrack(old);
    old.stop();
  }
  me.stream.addTrack(track);
  track.onended = showMediaButtons;
  // Every connection, including ones still connecting, gets it.
  const sending = kind === "video" ? myTrack("video") : track;
  const conns = [...[...peers.values()].map((p) => ({ pc: p.pc, open: p.open })), ...[...pending.values()].map((o) => ({ pc: o.pc, open: false }))];
  for (const { pc, open } of conns) {
    if (pc.signalingState === "closed") continue;
    const t = transceiverOf(pc, kind);
    if (t) await t.sender.replaceTrack(sending).catch(() => {});
    else if (sending && open) pc.addTrack(sending, me.stream); // an older call page: renegotiates over the data channel
  }
  if (kind === "video") void adaptVideo();
  // My own tile picks up the new track.
  const mine = document.querySelector(".tile.me");
  if (mine) {
    const v = mine.querySelector("video");
    if (!(kind === "video" && me.screen)) v.srcObject = new MediaStream(me.stream.getTracks());
    const st = mine.querySelector(".state");
    if (st && st.textContent === "No camera or microphone") st.textContent = camsPaused ? "Camera paused" : "";
  }
  gotMyTrack(track);
  return true;
}
/** extras.js hooks this to put a new microphone into a recording in progress. */
function gotMyTrack(track) {}

let mediaBusy = false;
async function toggleMedia(kind) {
  if (mediaBusy) return;
  const t = liveTrack(kind);
  if (t) {
    t.enabled = !t.enabled;
  } else {
    mediaBusy = true;
    $(kind === "audio" ? "mic" : "cam").disabled = true;
    try {
      await addMyTrack(kind);
    } finally {
      mediaBusy = false;
      $(kind === "audio" ? "mic" : "cam").disabled = false;
    }
  }
  showMediaButtons();
}

$("mic").onclick = () => void toggleMedia("audio");
$("cam").onclick = () => void toggleMedia("video");
$("screen").onclick = async () => {
  if (me.screen) return stopScreen();
  if (!navigator.mediaDevices.getDisplayMedia) return status("This browser can't share its screen.");
  try {
    me.screen = await navigator.mediaDevices.getDisplayMedia({ video: true });
  } catch {
    return;
  }
  const track = me.screen.getVideoTracks()[0];
  track.onended = stopScreen;
  await swapVideo(myTrack("video"));
  $("screen").textContent = "🖥 Stop sharing";
  showMediaButtons();
};
async function stopScreen() {
  if (!me.screen) return;
  me.screen.getTracks().forEach((t) => t.stop());
  me.screen = null;
  await swapVideo(myTrack("video"));
  $("screen").textContent = "🖥 Share screen";
  showMediaButtons();
}
async function swapVideo(track) {
  for (const p of peers.values()) {
    if (!p.open) continue;
    const t = transceiverOf(p.pc, "video");
    const s = (t && t.sender) || p.pc.getSenders().find((x) => x.track && x.track.kind === "video");
    if (s) await s.replaceTrack(track).catch(() => {});
    else if (track) p.pc.addTrack(track, me.stream || new MediaStream([track])); // renegotiates over the data channel
  }
  const mine = document.querySelector(".tile.me video");
  if (mine) mine.srcObject = track ? new MediaStream([track]) : me.stream;
}
// Between two people the button ends the call; in a group it only takes you out.
$("leave").textContent = pair ? "End call" : "Leave";
$("leave").title = pair ? "Ends the call for both of you" : "Takes you out of the call; it carries on for the others";
$("leave").onclick = () => endHere(pair, "");
window.addEventListener("pagehide", () => {
  leaveCall(true);
  if (keys) void keys.then(({ tag }) => toMessenger({ mc: "bye", tag }));
});

function leaveCall(quiet, why) {
  stopRingback();
  // Tell Messenger you left even when this tab stays open on its first screen.
  if (me.joined && !quiet && keys) void keys.then(({ tag }) => toMessenger({ mc: "bye", tag }));
  if (me.joined) leftAt = Date.now();
  me.joined = false;
  clearInterval(helloTimer);
  relaysLeave();
  for (const id of [...peers.keys()]) dropPeer(id, false);
  for (const id of [...pending.keys()]) dropPending(id);
  if (me.stream) me.stream.getTracks().forEach((t) => t.stop());
  if (me.screen) me.screen.getTracks().forEach((t) => t.stop());
  me.stream = me.screen = null;
  if (quiet) return;
  $("tiles").textContent = "";
  $("stage").hidden = true;
  $("lobby").hidden = false;
  status(why || "You left the call");
  // A window of its own (the popup, or the installed app's window) closes; a tab may refuse and stays on the lobby.
  setTimeout(() => !me.joined && window.close(), 400);
}

$("join").onclick = async () => {
  const name = $("name").value.trim().slice(0, 40) || "Guest";
  me.name = name;
  try {
    localStorage.setItem("call.name", name);
  } catch {}
  if (typeof RTCPeerConnection !== "function") {
    $("lobbyErr").textContent = "This browser can't make direct calls.";
    return;
  }
  $("join").disabled = true;
  me.stream = await getMedia($("wantVideo").checked, $("wantAudio").checked);
  const mine = tile(me.id, name, true);
  mine.video.srcObject = me.stream;
  if (!me.stream) mine.state.textContent = "No camera or microphone";
  // Off at join (or unavailable) still lets you turn it on later in the call.
  $("mic").disabled = $("cam").disabled = typeof navigator.mediaDevices?.getUserMedia !== "function";
  showMediaButtons();
  $("lobby").hidden = true;
  $("stage").hidden = false;
  $("join").disabled = false;
  me.joined = true;
  if (peers.size === 0) startRingback();
  void keys.then(({ tag }) => toMessenger({ mc: "joined", tag }));
  if (relay.up) relayJoin();
  relaysStart();
  countPeople();
  sayHello();
};

// For automated tests only: a read-only look at the call.
window.__call = {
  get me() {
    return me.id;
  },
  turn: () => turnRank.map((r) => ({ name: r.name, ms: Math.round(r.ms) })),
  video: () => ({ people: peopleCount(), paused: camsPaused }),
  relay: () => ({
    up: relay.up,
    started: relay.started,
    known: relayPeers.size,
    messenger: !!messenger,
    messengerFailed,
    routes: [relay, ...brokers].map((x) => ({ name: x.name, up: x.up, failed: x.failed, why: x.why })),
  }),
  peers: () =>
    [...peers].map(([id, p]) => ({
      id,
      name: p.name,
      state: p.pc.connectionState,
      open: p.open,
      tx: p.pc.getTransceivers().map((t) => `${t.receiver.track.kind}:${t.currentDirection}:${t.sender.track ? "sends" : "-"}`),
      route: p.q ? { relay: p.q.relay, rtt: p.q.rtt, loss: p.q.loss, turn: p.turnAt < turnRank.length ? turnRank[p.turnAt].name : "stun", relayOnly: p.relayOnly } : null,
      tracks: p.tile.video.srcObject ? p.tile.video.srcObject.getTracks().map((t) => `${t.kind}:${t.readyState}`) : [],
    })),
  paths: async () => {
    const out = [];
    for (const [, p] of peers) {
      const st = await p.pc.getStats();
      let pair = null;
      st.forEach((r) => {
        if (r.type === "transport" && r.selectedCandidatePairId) pair = st.get(r.selectedCandidatePairId);
      });
      const loc = pair && st.get(pair.localCandidateId);
      const rem = pair && st.get(pair.remoteCandidateId);
      out.push({ name: p.name, local: loc && loc.candidateType, remote: rem && rem.candidateType, bytesIn: pair && pair.bytesReceived });
    }
    return out;
  },
};

// ---- installed app ----------------------------------------------------------------
// The page can be installed as its own app window (no tabs, no address bar). The
// service worker only keeps the page's files; it never sees a call.
if ("serviceWorker" in navigator && location.protocol !== "file:") {
  navigator.serviceWorker.register("sw.js").catch((err) => console.warn("service worker", err));
}
let installPrompt = null;
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  installPrompt = e;
  $("install").hidden = false;
});
$("install").onclick = async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  const { outcome } = await installPrompt.userChoice.catch(() => ({ outcome: "dismissed" }));
  installPrompt = null;
  $("install").hidden = true;
  if (outcome === "accepted") $("installNote").hidden = false;
};
window.addEventListener("appinstalled", () => {
  $("install").hidden = true;
  $("installNote").hidden = false;
});
