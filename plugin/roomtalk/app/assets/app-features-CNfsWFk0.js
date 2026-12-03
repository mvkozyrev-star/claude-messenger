import { $n as y, An as runRetention, Cn as allBuckets, Ct as myRole, Dn as exportMarkdown, En as dayStart, Et as newMsgHooks, I as adminDb, Jt as roomHooks, Ln as a, Mt as openConv, N as startRingtone, Nt as openDm, On as measure, Ot as notice, P as stopRingtone, Rt as platform, Sn as DOC_LIMIT, Tn as auditMonth, X as convs, Y as convTitle, er as A, ft as isAway, ir as $, jn as staleBuckets, kn as readAudit, kt as notifyPrefs, l as fileMode, lt as givenName, m as setFileMode, nr as d, o as assetUsage, q as chatMode, rn as systemNotify, st as exportChats, tn as setTrayCall, u as fmtSize, wn as appendAudit, wt as nameOf, xt as messagesOf, y as onCall, yn as inQuiet, yt as me, zt as post } from "./app-core-BD6BT6ft.js";
// src/app/call.ts
/** The call page's address, set at build time. Empty: calls are off. */
var CALL_URL = "https://parasite-call.vercel.app/".trim().replace(/#.*$/, "");
var CALL_ORIGIN = (() => {
	try {
		return CALL_URL ? new URL(CALL_URL).origin : "";
	} catch {
		return "";
	}
})();
var SECRET = /^[A-Za-z0-9_-]{16,64}$/;
var MAX_SIGNAL = 3600;
/** The secret of a call link in a message, if the message has one for our call page. */
function callSecretIn(text) {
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
var callState = y({});
var secretOfTag = /* @__PURE__ */ new Map();
function setCallState(secret, st) {
	callState.value = {
		...callState.value,
		[secret]: st
	};
}
/** Call windows this page opened: their tag (a hash of the secret, as the room sees it) -> window. */
var windows = /* @__PURE__ */ new Map();
async function tagOf(secret) {
	const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`messenger-call/tag/${secret}`));
	return [...new Uint8Array(d)].slice(0, 12).map((b) => b.toString(16).padStart(2, "0")).join("");
}
function newSecret() {
	const bytes = crypto.getRandomValues(/* @__PURE__ */ new Uint8Array(16));
	return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
/** The call link for a secret. */
var callLink = (secret) => `${CALL_URL}#r=${secret}`;
/**
* This page's mark in each call: a short random word that goes on the link you
* open (so your call page can show it to the others' call pages) and in your
* join message (so everyone's Messenger knows the mark is you). When someone's
* call page sees a mark leave, its Messenger can say who left.
*/
var marks = /* @__PURE__ */ new Map();
function markOf(secret) {
	let m = marks.get(secret);
	if (!m) {
		m = Array.from(crypto.getRandomValues(/* @__PURE__ */ new Uint8Array(8)), (b) => "abcdefghijklmnopqrstuvwxyz234567"[b & 31]).join("");
		marks.set(secret, m);
	}
	return m;
}
/** Calls between two people (a direct message): when one of them leaves, the call is over. */
var pairCalls = /* @__PURE__ */ new Set();
/**
* The link you open to join a call: the call link with your mark, and "p=1"
* for a call between two people, so the call page ends it when either leaves.
*/
function joinLink(secret, pair, calling) {
	if (pair) pairCalls.add(secret);
	return `${callLink(secret)}&w=${markOf(secret)}${pairCalls.has(secret) ? "&p=1" : ""}${calling ? "&o=1" : ""}`;
}
/**
* A link that ends the call in the browser it opens in: the call page it loads
* tells the call's own tab there to hang up. For when Messenger has no link to
* the call's tab (the desktop app opens calls in your browser).
*/
var endLink = (secret, all) => `${callLink(secret)}&end=${all ? "all" : "me"}`;
/** Whether this page can reach the call's tab itself. */
var callLinked = (secret) => callState.value[secret] === "open";
/**
* Open the call in its own small browser window (no tabs) instead of a tab,
* where the browser allows it. Runs in the click, before the link's own
* action: when the window opens, the link's tab is cancelled; when it's
* refused (outside guests, some browsers), the link opens its tab as before.
* The desktop app hands every new window to your default browser, so there
* the link alone opens it, and only once.
*/
function popCall(e, secret) {
	if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
	const w = Math.min(1100, screen.availWidth - 40);
	const h = Math.min(760, screen.availHeight - 60);
	if (mayRunPrograms() && platform()?.caps.desktop?.childProcess) {
		e.preventDefault();
		appWindow(secret, w, h);
		return;
	}
	if (/Electron|Claude\//.test(navigator.userAgent)) return;
	const left = Math.max(0, Math.round((screen.availWidth - w) / 2));
	const top = Math.max(0, Math.round((screen.availHeight - h) / 2));
	let win = null;
	try {
		win = window.open(e.currentTarget?.href || joinLink(secret), "", `popup=yes,width=${w},height=${h},left=${left},top=${top}`);
	} catch {
		win = null;
	}
	if (win) e.preventDefault();
}
/**
* Whether this published page asks for "full-access" (its manifest tag says so).
* Claude refuses to publish that while outside people are invited to the
* artifact, so the tag leaves it out for now and calls open in the browser.
*/
function mayRunPrograms() {
	try {
		const m = JSON.parse(document.getElementById("claude-artifacts-manifest")?.textContent ?? "{}");
		return Array.isArray(m.permissions) && m.permissions.includes("full-access");
	} catch {
		return false;
	}
}
/** The browser process showing each call, by secret. */
var procs = /* @__PURE__ */ new Map();
async function browserPaths() {
	const d = platform()?.caps.desktop;
	const plat = await d?.os?.platform().catch(() => "") ?? "";
	const home = await d?.os?.homedir().catch(() => "") ?? "";
	if (plat === "win32") return {
		plat,
		profile: `${home}\\AppData\\Local\\ClaudeMessenger\\CallWindow`,
		list: [
			"C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
			"C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
			"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
			"C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
			`${home}\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe`
		]
	};
	return {
		plat,
		profile: `${home}/.claude-messenger/call-window`,
		list: plat === "darwin" ? [
			"/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
			"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
			"/Applications/Chromium.app/Contents/MacOS/Chromium"
		] : [
			"/usr/bin/microsoft-edge",
			"/usr/bin/google-chrome",
			"/usr/bin/chromium",
			"/usr/bin/chromium-browser"
		]
	};
}
function cantOpen(err) {
	const why = err instanceof Error ? err.message : String(err);
	notice.value = `Couldn't open the call window (${why}). Open the call link in your browser instead.`;
}
async function appWindow(secret, w, h) {
	const d = platform()?.caps.desktop;
	const cp = d?.childProcess;
	if (!d || !cp) return;
	if (procs.has(secret)) return;
	const link = joinLink(secret);
	for (const [s, p] of procs) {
		procs.delete(s);
		p.kill().catch(() => {});
		leftCall(s);
	}
	try {
		const { list, profile, plat } = await browserPaths();
		let path = "";
		for (const p of list) if (!path && await d.fs?.exists(p).catch(() => false)) path = p;
		if (!path) {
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
			"--no-default-browser-check"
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
			if (Date.now() - started > 3e3) leftCall(secret);
			updateOnCall();
		});
		proc.pid.then((pid) => pid && setCallState(secret, "open"));
	} catch (err) {
		cantOpen(err);
	}
}
/** Chat of each call this page has joined, so it can say when you left. */
var convOfSecret = /* @__PURE__ */ new Map();
/** Chat of each call this page has opened, kept after you leave (you may join again from the call's tab). */
var chatOfCall = /* @__PURE__ */ new Map();
/** Watch for the call page a call link just opened to answer. */
function callOpened(secret, conv) {
	if (!CALL_URL || !SECRET.test(secret)) return;
	if (conv) {
		convOfSecret.set(secret, conv);
		chatOfCall.set(secret, conv);
	}
	if (ringing.value?.secret === secret) stopRinging();
	tagOf(secret).then((tag) => secretOfTag.set(tag, secret));
	setCallState(secret, "waiting");
	setTimeout(() => {
		if (callState.value[secret] === "waiting") setCallState(secret, "quiet");
	}, 6e3);
}
var EV = /^📞call:(start|ring|join|end)\b/;
/** The call event a message carries, if it is one. */
function callEvent(text) {
	const secret = callSecretIn(text);
	if (!secret || !text) return null;
	const m = EV.exec(text.trimStart());
	if (!m) return {
		ev: /Calling again/.test(text) ? "ring" : "start",
		secret
	};
	const t = text.trimEnd();
	if (m[1] === "end") {
		if (/ all$/.test(t)) return {
			ev: "end",
			secret,
			all: true
		};
		const of = / for=([A-Za-z0-9_-]{1,64})$/.exec(t);
		return of ? {
			ev: "end",
			secret,
			of: of[1]
		} : {
			ev: "end",
			secret
		};
	}
	const w = / w=([a-z2-7]{6,16})$/.exec(t);
	return w ? {
		ev: m[1],
		secret,
		mark: w[1]
	} : {
		ev: m[1],
		secret
	};
}
var evText = (ev, secret) => `📞call:${ev} ${callLink(secret)}${ev === "end" ? "" : ` w=${markOf(secret)}`}`;
var RING_MS = 9e4;
/** The calls in a chat, in the order they started. */
function callsIn(conv) {
	const out = /* @__PURE__ */ new Map();
	const pair = convs.value[conv]?.kind === "dm";
	const msgs = messagesOf(conv).filter((m) => !m.del && !m.ai && !m.sealed).sort((a, b) => a.st - b.st);
	for (const m of msgs) {
		const e = callEvent(m.text);
		if (!e) continue;
		let c = out.get(e.secret);
		if (!c) {
			c = {
				secret: e.secret,
				by: m.by,
				at: m.st,
				first: m.id,
				ringAt: m.st,
				joined: /* @__PURE__ */ new Map([[m.by, m.st]]),
				left: /* @__PURE__ */ new Map(),
				marks: /* @__PURE__ */ new Map()
			};
			if (e.mark) c.marks.set(e.mark, m.by);
			out.set(e.secret, c);
			continue;
		}
		if (e.ev === "end") {
			if (e.of) {
				if (c.joined.has(e.of) && !c.left.has(e.of)) c.left.set(e.of, m.st);
			} else c.left.set(m.by, m.st);
			if (e.all) {
				for (const u of c.joined.keys()) if (!c.left.has(u)) c.left.set(u, m.st);
			}
			const still = [...c.joined.keys()].filter((u) => !c.left.has(u));
			if (pair && c.joined.size > 1 && still.length === 1) c.left.set(still[0], m.st);
		} else {
			if (e.mark) c.marks.set(e.mark, m.by);
			if (e.ev === "ring" || e.ev === "start") c.ringAt = m.st;
			if (!c.joined.has(m.by)) c.joined.set(m.by, m.st);
			c.left.delete(m.by);
		}
	}
	return [...out.values()];
}
/** Whether someone may still be in the call. */
function callLive(c, now = Date.now()) {
	if (now - c.at >= 72e5 || ![...c.joined.keys()].some((u) => !c.left.has(u))) return false;
	return c.joined.size > 1 || now - c.ringAt < RING_MS;
}
/** What a call's line says, for this viewer. */
function callLine(c, now = Date.now()) {
	const uid = me.value?.uid;
	const live = callLive(c, now);
	const others = [...c.joined.keys()].filter((u) => u !== c.by);
	const who = nameOf(c.by);
	if (!others.length) {
		if (live && now - c.ringAt < RING_MS) return {
			kind: "ringing",
			text: c.by === uid ? "You're calling…" : `${who} is calling…`
		};
		return {
			kind: "missed",
			text: c.by === uid ? "You called · no answer" : `Missed call from ${who}`
		};
	}
	if (live) return {
		kind: "live",
		text: `Call in progress · started by ${c.by === uid ? "you" : who}`
	};
	const answered = Math.min(...others.map((u) => c.joined.get(u)));
	const ended = c.left.size ? Math.max(...c.left.values()) : 0;
	return {
		kind: "done",
		text: ended > answered ? `Call · ${duration(ended - answered)}` : "Call"
	};
}
function duration(ms) {
	const s = Math.round(ms / 1e3);
	if (s < 60) return `${s} s`;
	const m = Math.round(s / 60);
	if (m < 60) return `${m} min`;
	return `${Math.floor(m / 60)} h ${m % 60} min`;
}
/** The newest call in a chat that someone may still be in. */
function activeCall(conv, now = Date.now()) {
	const live = callsIn(conv).filter((c) => callLive(c, now));
	return live[live.length - 1] ?? null;
}
/** A new call's secret per chat, made before the click so the Call link can point at it. */
var nextSecret = /* @__PURE__ */ new Map();
/** Where a chat's Call link goes: the call running there, or a new one. */
function callTarget(conv) {
	const live = activeCall(conv);
	if (live) return {
		secret: live.secret,
		live
	};
	let s = nextSecret.get(conv);
	if (!s) nextSecret.set(conv, s = newSecret());
	return {
		secret: s,
		live: null
	};
}
/**
* The click on a chat's Call link (the link opens the call page itself).
* Starts a call, or joins the one running; joining after the ring has ended,
* with nobody else in it, rings the others again.
*/
function callClicked(conv, secret) {
	if (ringing.value?.conv === conv) stopRinging();
	const live = activeCall(conv);
	const uid = me.value?.uid ?? "";
	if (!live || live.secret !== secret) {
		nextSecret.delete(conv);
		post(conv, evText("start", secret));
	} else if (Date.now() - live.ringAt > RING_MS && ![...live.joined.keys()].some((u) => u !== uid && !live.left.has(u))) post(conv, evText("ring", secret));
	else if (!live.joined.has(uid) || live.left.has(uid)) post(conv, evText("join", secret));
	callOpened(secret, conv);
}
/** The click on the Call link beside a person: their direct message, then its call. */
function personCallClicked(uid, secret) {
	const conv = openDm(uid);
	openConv(conv);
	callClicked(conv, secret);
}
var AWAY_MS = 8e3;
var BACK_MS = 2e3;
var lastHere = Date.now();
var lastActive = 0;
var backT = 0;
for (const ev of [
	"pointerdown",
	"pointermove",
	"keydown",
	"wheel"
]) window.addEventListener(ev, () => lastActive = Date.now(), {
	capture: true,
	passive: true
});
setInterval(() => {
	if (document.visibilityState !== "visible" || !(document.hasFocus() || Date.now() - lastActive < 1500)) return;
	const now = Date.now();
	const away = now - lastHere;
	lastHere = now;
	if (away < AWAY_MS) return;
	clearTimeout(backT);
	backT = window.setTimeout(() => Date.now() - lastHere < 1500 && closeUnheard(now), BACK_MS);
}, 500);
/** Close, for you, the calls this page can't hear from that you joined before going away. */
function closeUnheard(back) {
	const uid = me.value?.uid ?? "";
	for (const conv of Object.keys(convs.value)) for (const c of callsIn(conv)) {
		if (!callLive(c) || !inCall(c) || callLinked(c.secret) || procs.has(c.secret)) continue;
		if ((c.joined.get(uid) ?? Infinity) + AWAY_MS > back) continue;
		endCall(conv, c.secret, convs.value[conv]?.kind === "dm");
	}
}
var ALONE_MS = 5e3;
function soloCheck(conv, secret) {
	if (convs.value[conv]?.kind !== "group") return;
	setTimeout(() => {
		const uid = me.value?.uid ?? "";
		const c = callsIn(conv).find((x) => x.secret === secret);
		if (!c || !callLive(c) || c.joined.size < 2) return;
		const still = [...c.joined.keys()].filter((u) => !c.left.has(u));
		if (still.length !== 1 || still[0] === uid) return;
		post(conv, `${evText("end", secret)} for=${still[0]}`);
	}, ALONE_MS);
}
setInterval(() => {
	const uid = me.value?.uid ?? "";
	for (const [secret, conv] of convOfSecret) {
		if (callState.value[secret] !== "open") continue;
		const c = callsIn(conv).find((x) => x.secret === secret);
		if (c && c.left.has(uid)) post(conv, evText("join", secret));
	}
}, 5e3);
/** Whether you're in this call, as far as the chat knows. */
function inCall(c) {
	const uid = me.value?.uid ?? "";
	return c.joined.has(uid) && !c.left.has(uid);
}
/**
* Leave a call from Messenger (the button on its line), for when its tab closed
* without Messenger hearing, as when it opened in another browser. In a direct
* message, or with everyone: the call ends for all.
*/
function endCall(conv, secret, all) {
	convOfSecret.delete(secret);
	const proc = procs.get(secret);
	procs.delete(secret);
	proc?.kill().catch(() => {});
	hangUp(secret, all);
	if (ringing.value?.secret === secret) stopRinging();
	post(conv, `${evText("end", secret)}${all ? " all" : ""}`);
	if (!all) soloCheck(conv, secret);
	updateOnCall();
}
/**
* Tell the call's tab (when this page has a link to it) to leave the call, or
* to end it for everyone: it passes that to the other call pages directly, so
* their tabs hang up too. Then close the tab if the browser lets us.
*/
function hangUp(secret, all) {
	tagOf(secret).then((tag) => {
		const w = windows.get(tag);
		windows.delete(tag);
		if (callState.value[secret] === "open") setCallState(secret, "quiet");
		if (w) {
			try {
				w.postMessage({
					mc: "end",
					all
				}, CALL_ORIGIN);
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
/** Note in the chat that you left a call (when this page knows: the call page said so, or its tab closed). */
function leftCall(secret) {
	const conv = convOfSecret.get(secret);
	if (!conv) return;
	convOfSecret.delete(secret);
	post(conv, `${evText("end", secret)}${convs.value[conv]?.kind === "dm" ? " all" : ""}`);
	soloCheck(conv, secret);
	updateOnCall();
}
/** An incoming call shown on the page until it is joined, dismissed or rings out. */
var ringing = y(null);
var ringT = 0;
/** Whether a call should still ring here: nobody hung up on it, it isn't over, and you're not in it. */
function stillRinging(conv, secret) {
	const c = callsIn(conv).find((x) => x.secret === secret);
	if (!c) return true;
	const uid = me.value?.uid ?? "";
	if (Date.now() - c.ringAt >= RING_MS || !callLive(c)) return false;
	if (c.left.has(c.by)) return false;
	return !(c.joined.has(uid) && !c.left.has(uid));
}
/** Stop the ring if the call it's for has ended or been answered here. */
function checkRinging() {
	const r = ringing.value;
	if (r && !stillRinging(r.conv, r.secret)) stopRinging();
}
function stopRinging() {
	ringing.value = null;
	clearTimeout(ringT);
	stopRingtone();
	setTrayCall(null);
}
/** The click on the ringing call's Join link. */
function answerRing() {
	const r = ringing.value;
	if (!r) return;
	stopRinging();
	openConv(r.conv);
	post(r.conv, evText("join", r.secret));
	callOpened(r.secret, r.conv);
}
newMsgHooks.push((conv, m, text) => {
	const e = m.ai ? null : callEvent(text);
	if (!e) return false;
	if (e.ev === "join" || e.ev === "end") {
		if (m.by === me.value?.uid && ringing.value?.secret === e.secret) stopRinging();
		if (e.ev === "end" && ringing.value?.secret === e.secret) setTimeout(checkRinging, 0);
		if (e.ev === "end" && !e.of && Date.now() - m.st < 6e4 && (e.all || m.by === me.value?.uid) && convOfSecret.has(e.secret)) {
			convOfSecret.delete(e.secret);
			hangUp(e.secret, false);
		}
		return true;
	}
	if (Date.now() - m.st > RING_MS || chatMode(conv) === "mute" || convOfSecret.has(e.secret) || !stillRinging(conv, e.secret)) return true;
	const c = convs.value[conv];
	const who = nameOf(m.by);
	const where = c && c.kind === "group" ? ` in ${convTitle(c)}` : "";
	ringing.value = {
		conv,
		secret: e.secret,
		by: m.by,
		at: Date.now()
	};
	clearTimeout(ringT);
	ringT = window.setTimeout(stopRinging, RING_MS);
	if (!inQuiet(notifyPrefs.value.quiet, /* @__PURE__ */ new Date())) startRingtone();
	const label = `📞 Join ${who}'s call`.slice(0, 60);
	setTrayCall({
		label,
		href: joinLink(e.secret)
	});
	if (isAway()) systemNotify(`📞 ${who} is calling${where}. Open RoomTalk and press Join, or pick "${label}" on its tray icon.`);
	return true;
});
window.addEventListener("message", (e) => {
	if (!CALL_ORIGIN || e.origin !== CALL_ORIGIN || !e.source) return;
	const m = e.data;
	if (!m || typeof m !== "object" || typeof m.tag !== "string" || !/^[0-9a-f]{24}$/.test(m.tag)) return;
	const src = e.source;
	const known = windows.get(m.tag);
	if (known && known !== src) return;
	if (!known) {
		if (!openedByLink(src)) return;
		windows.set(m.tag, src);
	}
	if (m.mc === "bye") {
		const secret = secretOfTag.get(m.tag);
		if (secret) leftCall(secret);
		return;
	}
	if (m.mc === "joined") {
		const secret = secretOfTag.get(m.tag);
		const conv = secret && chatOfCall.get(secret);
		if (!secret || !conv) return;
		setCallState(secret, "open");
		convOfSecret.set(secret, conv);
		const c = callsIn(conv).find((x) => x.secret === secret);
		if (c && !inCall(c) && myRole.value !== "reader") post(conv, evText("join", secret));
		updateOnCall();
		return;
	}
	if (m.mc === "gone") {
		const secret = secretOfTag.get(m.tag);
		const conv = secret && chatOfCall.get(secret);
		if (!secret || !conv || typeof m.w !== "string") return;
		const c = callsIn(conv).find((x) => x.secret === secret);
		const who = c?.marks.get(m.w);
		if (c && who && who !== me.value?.uid && c.joined.has(who) && !c.left.has(who) && myRole.value !== "reader") post(conv, `${evText("end", secret)} for=${who}`);
		return;
	}
	if (m.mc === "ready") {
		const secret = secretOfTag.get(m.tag);
		if (secret) setCallState(secret, "open");
		src.postMessage({
			mc: "ready",
			name: me.value ? nameOf(me.value.uid) : ""
		}, CALL_ORIGIN);
		return;
	}
	if (m.mc === "signal" && typeof m.data === "string" && m.data.length <= MAX_SIGNAL) {
		const room = platform()?.caps.room;
		if (!room) return void src.postMessage({
			mc: "error",
			text: "Messenger isn't connected right now."
		}, CALL_ORIGIN);
		room.emit("post", { call: {
			tag: m.tag,
			data: m.data
		} }).catch(() => {
			src.postMessage({
				mc: "error",
				text: "Messenger couldn't pass the call setup on. Your access may not allow it."
			}, CALL_ORIGIN);
		});
	}
});
/** Whether this window is a tab we opened (window.open or the rel=opener link). */
function openedByLink(src) {
	try {
		return src.opener === window;
	} catch {
		return false;
	}
}
roomHooks.push((_by, sameTab, data) => {
	if (sameTab || !data || typeof data !== "object") return;
	const c = data.call;
	if (!c || typeof c.tag !== "string" || typeof c.data !== "string" || c.data.length > MAX_SIGNAL) return;
	const w = windows.get(c.tag);
	if (!w) return;
	if (w.closed) return void windows.delete(c.tag);
	w.postMessage({
		mc: "signal",
		data: c.data
	}, CALL_ORIGIN);
});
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
}, 3e3);
/** Whether you're in a call: a call tab of this page is open, or a call you joined here has someone else in it. */
function updateOnCall() {
	const uid = me.value?.uid ?? "";
	let on = procs.size > 0;
	if (!on) for (const [secret, conv] of convOfSecret) {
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
// src/app/connectors.ts
var CALENDAR = "Google Calendar";
var MAIL = "Gmail";
/** Whether this page can reach connectors at all. */
function hasConnectors() {
	return !!platform()?.caps.mcp;
}
var actionOpen = y(null);
function startAction(kind, conv, text = "") {
	const c = convs.value[conv];
	actionOpen.value = {
		kind,
		conv,
		title: text ? firstLine(text) : c ? convTitle(c) : "",
		text
	};
}
function firstLine(t) {
	return (t.replace(/@\[[^\]]+\]/g, (m) => `@${nameOf(m.slice(2, -1))}`).split("\n").find((x) => x.trim()) ?? "").replace(/[*_`#>]/g, "").trim().slice(0, 120);
}
/** A message's text made readable outside Messenger (mentions as names, no Markdown marks). */
function plain(t) {
	return t.replace(/@\[([^\]]+)\]/g, (_m, u) => `@${nameOf(u)}`).replace(/\*\*|__|`/g, "").slice(0, 8e3);
}
var EMAIL = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/;
/** Split typed addresses; returns the bad ones too. */
function addresses(raw) {
	const parts = raw.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);
	return {
		ok: parts.filter((x) => EMAIL.test(x)),
		bad: parts.filter((x) => !EMAIL.test(x))
	};
}
function explain(e, server, write) {
	const err = e ?? {};
	const code = err.code ?? "upstream_error";
	const ambiguous = write && (code === "server_unavailable" || code === "upstream_error" || code === "tool_error");
	const base = {
		server_not_connected: `${server} isn't connected to your Claude account. Add it in claude.ai Settings → Connectors, then try again.`,
		needs_reauth: `${server} needs you to sign in again. Reconnect it in claude.ai Settings → Connectors.`,
		selection_required: `You have more than one ${server} connector. Pick one when Claude asks, then try again.`,
		approval_required: `This needs your OK. Press the button again and choose Allow when Claude asks.`,
		not_in_manifest: `You turned ${server} off for Messenger, or declined it. You can allow it from this page's Permissions menu.`,
		blocked_by_policy: `Your organization doesn't allow ${server} here.`,
		rate_limited: `${server} is busy. Wait a minute and try again.`,
		tool_error: `${server} said: ${String(err.message ?? "it couldn't do that").slice(0, 200)}`
	}[code] ?? `${server} didn't answer (${code}).`;
	return {
		ok: false,
		maybeDone: ambiguous,
		text: ambiguous ? `${base} It may have gone through anyway: check ${server} before trying again.` : base
	};
}
function linkIn(p, keys) {
	const o = p ?? {};
	for (const k of keys) {
		const v = o[k];
		if (typeof v === "string" && v.startsWith("https://")) return v;
	}
	return "";
}
/** Local "YYYY-MM-DDTHH:MM:00" with no offset; the calendar uses your own time zone. */
function local(date, time, addMin = 0) {
	const [y = 0, mo = 1, d = 1] = date.split("-").map(Number);
	const [h = 0, mi = 0] = time.split(":").map(Number);
	const t = new Date(y, mo - 1, d, h, mi + addMin);
	const p = (n) => String(n).padStart(2, "0");
	return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}T${p(t.getHours())}:${p(t.getMinutes())}:00`;
}
async function addEvent(e) {
	const mcp = platform()?.caps.mcp;
	if (!mcp) return {
		ok: false,
		maybeDone: false,
		text: "Connectors aren't available on this page."
	};
	const input = {
		summary: e.summary.slice(0, 300),
		startTime: e.allDay ? local(e.date, "00:00") : local(e.date, e.start),
		endTime: e.allDay ? local(e.date, "00:00", 1440) : local(e.date, e.start, e.minutes)
	};
	if (e.allDay) input.allDay = true;
	if (e.description.trim()) input.description = e.description.slice(0, 8e3);
	if (e.location.trim()) input.location = e.location.slice(0, 300);
	if (e.guests.length) input.attendees = e.guests.slice(0, 50).map((email) => ({ email }));
	if (e.meet) input.addGoogleMeetUrl = true;
	try {
		const r = await mcp.callTool(CALENDAR, "create_event", input);
		return {
			ok: true,
			url: linkIn(r.payload ?? r.structuredContent, [
				"htmlLink",
				"url",
				"viewUrl"
			])
		};
	} catch (x) {
		return explain(x, CALENDAR, true);
	}
}
async function sendMail(m, draft) {
	const mcp = platform()?.caps.mcp;
	if (!mcp) return {
		ok: false,
		maybeDone: false,
		text: "Connectors aren't available on this page."
	};
	const input = {
		to: m.to.slice(0, 50),
		subject: m.subject.slice(0, 300),
		body: m.body.slice(0, 2e4)
	};
	if (m.cc.length) input.cc = m.cc.slice(0, 50);
	try {
		const r = await mcp.callTool(MAIL, draft ? "create_draft" : "send_message", input);
		return {
			ok: true,
			url: linkIn(r.payload ?? r.structuredContent, ["viewUrl", "url"])
		};
	} catch (x) {
		return explain(x, MAIL, true);
	}
}
async function listConnectors() {
	const mcp = platform()?.caps.mcp;
	if (!mcp?.listTools) return {
		ok: false,
		text: "Connectors aren't available on this page."
	};
	try {
		return {
			ok: true,
			servers: ((await mcp.listTools()).servers ?? []).filter((s) => s.kind !== "artifact")
		};
	} catch (x) {
		return {
			ok: false,
			text: explain(x, "Connectors", false).text
		};
	}
}
var LONG = /^(body|text|content|description|markdown|message|notes?|prompt|query_text)$/i;
function fieldsOf(schema) {
	const s = schema;
	if (!s || typeof s !== "object" || !s.properties || typeof s.properties !== "object") return null;
	const req = new Set(Array.isArray(s.required) ? s.required : []);
	return Object.entries(s.properties).slice(0, 40).map(([name, raw]) => {
		const p = raw ?? {};
		const t = Array.isArray(p.type) ? p.type.find((x) => x !== "null") : p.type;
		let type = "json";
		if (Array.isArray(p.enum) && p.enum.every((x) => typeof x === "string")) type = "choice";
		else if (t === "string") type = LONG.test(name) ? "long" : "text";
		else if (t === "number" || t === "integer") type = "number";
		else if (t === "boolean") type = "bool";
		else if (t === "array" && (p.items?.type === "string" || p.items?.type === "number")) type = "list";
		return {
			name,
			label: (p.title || name).replace(/_/g, " "),
			help: String(p.description ?? "").slice(0, 300),
			required: req.has(name),
			type,
			choices: type === "choice" ? p.enum.slice(0, 50) : []
		};
	});
}
async function describe(server, tool) {
	const mcp = platform()?.caps.mcp;
	if (!mcp?.describeTool) return null;
	try {
		return fieldsOf((await mcp.describeTool(server, tool)).inputSchema);
	} catch {
		return null;
	}
}
/** Turn the typed values into the tool's input; returns an error text for a bad value. */
function inputOf(fields, values) {
	const input = {};
	for (const f of fields) {
		const v = values[f.name];
		if (f.type === "bool") {
			if (v === true) input[f.name] = true;
			continue;
		}
		const sv = typeof v === "string" ? v.trim() : "";
		if (!sv) {
			if (f.required) return { bad: `${f.label} is needed.` };
			continue;
		}
		if (f.type === "number") {
			const n = Number(sv);
			if (!Number.isFinite(n)) return { bad: `${f.label} must be a number.` };
			input[f.name] = n;
		} else if (f.type === "list") input[f.name] = sv.split(/\s*[,;\n]\s*/).filter(Boolean);
		else if (f.type === "json") try {
			input[f.name] = JSON.parse(sv);
		} catch {
			return { bad: `${f.label} must be JSON, like {"key": "value"} or ["a", "b"].` };
		}
		else input[f.name] = typeof v === "string" ? v : "";
	}
	return { input };
}
async function runTool(server, tool, input, write) {
	const mcp = platform()?.caps.mcp;
	if (!mcp) return {
		ok: false,
		text: "Connectors aren't available on this page."
	};
	try {
		const r = await mcp.callTool(server, tool, input);
		const body = r.payload ?? r.structuredContent ?? r.content ?? r;
		let text = "";
		if (Array.isArray(body) && body.every((x) => x?.type === "text")) text = body.map((x) => String(x.text ?? "")).join("\n");
		else if (typeof body === "string") text = body;
		else text = JSON.stringify(body, null, 2) ?? "";
		const links = [...new Set(text.match(/https:\/\/[^\s"'<>\)\]]+/g) ?? [])].slice(0, 8);
		return {
			ok: true,
			text: text.slice(0, 2e4) || "Done.",
			links
		};
	} catch (x) {
		return {
			ok: false,
			text: explain(x, server, write).text
		};
	}
}
/** Fill a tool's fields from a message: its first line into a title-like field, its text into a long field. */
function prefill(fields, text) {
	const out = {};
	if (!text) return out;
	const title = fields.find((f) => f.type === "text" && /^(summary|subject|title|name)$/i.test(f.name));
	if (title) out[title.name] = firstLine(text);
	const long = fields.find((f) => f.type === "long");
	if (long) out[long.name] = plain(text);
	return out;
}
// src/app/AdminPanel.tsx
var isoDay = (t) => new Date(t).toISOString().slice(0, 10);
function AdminPanel() {
	return /* @__PURE__ */ a("div", {
		class: "admin",
		children: [
			/* @__PURE__ */ a(StorageMeter, {}),
			/* @__PURE__ */ a(FileStorage, {}),
			/* @__PURE__ */ a(Export, {}),
			me.value?.canStore && /* @__PURE__ */ a(Retention, {}),
			/* @__PURE__ */ a(AuditLog, {})
		]
	});
}
function StorageMeter() {
	const [st, setSt] = d(null);
	const [busy, setBusy] = d(false);
	const run = async () => {
		const db = adminDb();
		if (!db) return;
		setBusy(true);
		try {
			setSt(await measure(db));
		} finally {
			setBusy(false);
		}
	};
	A(() => void run(), []);
	const pct = st ? Math.min(100, st.docs / DOC_LIMIT * 100) : 0;
	return /* @__PURE__ */ a("section", { children: [
		/* @__PURE__ */ a("h3", { children: "Storage" }),
		!st ? /* @__PURE__ */ a("p", {
			class: "muted small",
			children: busy ? "Counting…" : "Not measured yet."
		}) : /* @__PURE__ */ a($, { children: [
			/* @__PURE__ */ a("div", {
				class: "meter",
				role: "meter",
				"aria-valuemin": 0,
				"aria-valuemax": DOC_LIMIT,
				"aria-valuenow": st.docs,
				"aria-label": "Documents used",
				children: /* @__PURE__ */ a("span", {
					style: { width: `${pct}%` },
					class: pct > 80 ? "high" : ""
				})
			}),
			/* @__PURE__ */ a("p", {
				class: "small",
				children: [
					/* @__PURE__ */ a("strong", { children: st.docs.toLocaleString() }),
					" of ",
					DOC_LIMIT.toLocaleString(),
					" documents · about ",
					fmtSize(st.bytes),
					" ·",
					" ",
					st.oldestWeek ? `oldest messages from week ${st.oldestWeek}` : "no messages yet"
				]
			}),
			/* @__PURE__ */ a("p", {
				class: "muted small",
				children: Object.entries(st.byCollection).filter(([, n]) => n > 0).map(([c, n]) => `${LABELS[c] ?? c} ${n}`).join(" · ")
			})
		] }),
		/* @__PURE__ */ a("div", {
			class: "row",
			children: /* @__PURE__ */ a("button", {
				onClick: () => void run(),
				disabled: busy,
				children: busy ? "Counting…" : "Count again"
			})
		})
	] });
}
var LABELS = {
	conv: "chats",
	b: "message pages",
	people: "people",
	pk: "device keys",
	f: "files",
	fc: "file pieces",
	inbox: "waiting shares",
	audit: "audit months"
};
function Export() {
	const all = Object.values(convs.value).sort((a, b) => convTitle(a).localeCompare(convTitle(b)));
	const [pick, setPick] = d(new Set(all.map((c) => c.id)));
	const [from, setFrom] = d(isoDay(Date.now() - 2592e6));
	const [to, setTo] = d(isoDay(Date.now()));
	const [msg, setMsg] = d("");
	const [busy, setBusy] = d(false);
	const dl = platform()?.caps.downloads;
	const save = async (fmt) => {
		const a = dayStart(from);
		const b = dayStart(to);
		if (Number.isNaN(a) || Number.isNaN(b) || b < a) return setMsg("Pick a start date on or before the end date.");
		if (pick.size === 0) return setMsg("Pick at least one chat.");
		setBusy(true);
		setMsg("");
		try {
			const x = await exportChats([...pick], a, b + 864e5);
			const body = fmt === "json" ? JSON.stringify(x, null, 2) : exportMarkdown(x);
			const name = `claude-messenger-${from}-to-${to}.${fmt}`;
			await dl.save({
				filename: name,
				data: new Blob([body], { type: fmt === "json" ? "application/json" : "text/markdown" })
			});
			setMsg(`Saved ${x.messages.length} message${x.messages.length === 1 ? "" : "s"} as ${name}.`);
		} catch (e) {
			const code = e?.code;
			setMsg(code === "declined" ? "" : `Couldn't save (${code ?? "error"}).`);
		} finally {
			setBusy(false);
		}
	};
	return /* @__PURE__ */ a("section", { children: [
		/* @__PURE__ */ a("h3", { children: "Export" }),
		/* @__PURE__ */ a("ul", {
			class: "pick-list",
			children: all.map((c) => /* @__PURE__ */ a("li", { children: /* @__PURE__ */ a("label", {
				class: "check",
				children: [/* @__PURE__ */ a("input", {
					type: "checkbox",
					checked: pick.has(c.id),
					onChange: (e) => {
						const n = new Set(pick);
						if (e.target.checked) n.add(c.id);
						else n.delete(c.id);
						setPick(n);
					}
				}), c.kind === "group" ? `# ${c.name}` : convTitle(c)]
			}) }, c.id))
		}),
		/* @__PURE__ */ a("div", {
			class: "row",
			children: [/* @__PURE__ */ a("label", { children: ["From ", /* @__PURE__ */ a("input", {
				type: "date",
				value: from,
				onChange: (e) => setFrom(e.target.value)
			})] }), /* @__PURE__ */ a("label", { children: ["to ", /* @__PURE__ */ a("input", {
				type: "date",
				value: to,
				onChange: (e) => setTo(e.target.value)
			})] })]
		}),
		dl ? /* @__PURE__ */ a("div", {
			class: "row",
			children: [/* @__PURE__ */ a("button", {
				disabled: busy,
				onClick: () => void save("json"),
				children: "Save as JSON"
			}), /* @__PURE__ */ a("button", {
				disabled: busy,
				onClick: () => void save("md"),
				children: "Save as Markdown"
			})]
		}) : /* @__PURE__ */ a("p", {
			class: "muted small",
			children: "Saving files isn't available in this view."
		}),
		/* @__PURE__ */ a("p", {
			class: "muted small",
			children: "Dates are whole days in UTC. Encrypted direct messages are included only where this device can read them."
		}),
		msg && /* @__PURE__ */ a("p", {
			class: "small",
			children: msg
		})
	] });
}
function FileStorage() {
	const [use, setUse] = d(null);
	const [msg, setMsg] = d("");
	A(() => {
		assetUsage().then(setUse);
	}, []);
	const can = !!me.value?.canStore;
	const pick = (m) => void setFileMode(m).then(setMsg);
	return /* @__PURE__ */ a("section", { children: [
		/* @__PURE__ */ a("h3", { children: "Files" }),
		/* @__PURE__ */ a("p", {
			class: "muted small",
			children: "New files go to Claude's file storage for this artifact, not its database, where Claude allows it. Claude may not serve those files to guests from outside your organization, so by default a chat with such a guest keeps its files in the database. Files already shared stay where they are."
		}),
		/* @__PURE__ */ a("div", {
			class: "row",
			children: [
				["auto", "File storage, database for chats with outside guests"],
				["assets", "Always file storage"],
				["db", "Always the database"]
			].map(([m, label]) => /* @__PURE__ */ a("label", {
				class: "small",
				children: [
					/* @__PURE__ */ a("input", {
						type: "radio",
						name: "filemode",
						checked: fileMode.value === m,
						disabled: !can,
						onChange: () => pick(m)
					}),
					" ",
					label
				]
			}, m))
		}),
		fileMode.value === "assets" && /* @__PURE__ */ a("p", {
			class: "small warn-text",
			children: "Check with one guest that they can open a new file. If they can't, switch back."
		}),
		!can && /* @__PURE__ */ a("p", {
			class: "muted small",
			children: "Only the owner or an Editor can change this."
		}),
		use && /* @__PURE__ */ a("p", {
			class: "muted small",
			children: [
				"File storage: ",
				use.files,
				" of ",
				use.maxFiles,
				" files, ",
				fmtSize(use.bytes),
				" of ",
				fmtSize(use.maxBytes),
				"."
			]
		}),
		msg && /* @__PURE__ */ a("p", {
			class: "small",
			children: msg
		})
	] });
}
function Retention() {
	const [days, setDays] = d(180);
	const [preview, setPreview] = d(null);
	const [typed, setTyped] = d("");
	const [msg, setMsg] = d("");
	const [busy, setBusy] = d(false);
	const phrase = `delete older than ${days} days`;
	const ok = Number.isInteger(days) && days >= 7;
	const check = async () => {
		const db = adminDb();
		if (!db || !ok) return;
		setBusy(true);
		try {
			const all = await allBuckets(db);
			const gone = new Set(staleBuckets(all, days, Date.now()));
			setPreview(all.filter((d) => gone.has(d.id)).reduce((n, d) => n + Object.keys(d.b.msgs ?? {}).length, 0));
		} finally {
			setBusy(false);
		}
	};
	A(() => {
		setPreview(null);
		setTyped("");
	}, [days]);
	const run = async () => {
		const db = adminDb();
		if (!db || typed.trim() !== phrase) return;
		setBusy(true);
		try {
			const r = await runRetention(db, days, Date.now(), platform()?.caps.assets);
			await appendAudit(db, {
				t: Date.now(),
				by: me.value.uid,
				what: "retention",
				detail: `${days} days: ${r.buckets} message pages, ${r.files} files`
			}).catch(() => {});
			setMsg(`Done: removed ${r.buckets} message page${r.buckets === 1 ? "" : "s"} and ${r.files} file${r.files === 1 ? "" : "s"}.`);
			setTyped("");
			setPreview(null);
		} catch (e) {
			setMsg(`Stopped: ${e?.code ?? "error"}. Nothing newer than ${days} days was touched.`);
		} finally {
			setBusy(false);
		}
	};
	return /* @__PURE__ */ a("section", { children: [
		/* @__PURE__ */ a("h3", { children: "Retention" }),
		/* @__PURE__ */ a("p", {
			class: "muted small",
			children: "Deletes every message page whose newest message is older than this, and files only those messages used. Newer messages are never touched. This can't be undone."
		}),
		/* @__PURE__ */ a("div", {
			class: "row",
			children: [/* @__PURE__ */ a("label", { children: [
				"Older than ",
				/* @__PURE__ */ a("input", {
					type: "number",
					min: 7,
					max: 3650,
					value: days,
					onInput: (e) => setDays(Number(e.target.value))
				}),
				" days"
			] }), /* @__PURE__ */ a("button", {
				disabled: busy || !ok,
				onClick: () => void check(),
				children: "Check"
			})]
		}),
		!ok && /* @__PURE__ */ a("p", {
			class: "small warn-text",
			children: "At least 7 days."
		}),
		preview !== null && (preview === 0 ? /* @__PURE__ */ a("p", {
			class: "small",
			children: "Nothing is that old."
		}) : /* @__PURE__ */ a("div", {
			class: "confirm-box",
			children: [/* @__PURE__ */ a("p", {
				class: "small",
				children: [
					"This removes ",
					/* @__PURE__ */ a("strong", { children: preview }),
					" message",
					preview === 1 ? "" : "s",
					". To go ahead, type ",
					/* @__PURE__ */ a("code", { children: phrase }),
					"."
				]
			}), /* @__PURE__ */ a("div", {
				class: "row",
				children: [/* @__PURE__ */ a("input", {
					type: "text",
					"aria-label": "Confirmation",
					value: typed,
					onInput: (e) => setTyped(e.target.value)
				}), /* @__PURE__ */ a("button", {
					class: "danger",
					disabled: busy || typed.trim() !== phrase,
					onClick: () => void run(),
					children: "Delete"
				})]
			})]
		})),
		msg && /* @__PURE__ */ a("p", {
			class: "small",
			children: msg
		})
	] });
}
function AuditLog() {
	const [rows, setRows] = d(null);
	A(() => {
		const db = adminDb();
		if (!db) return;
		const now = Date.now();
		const months = [auditMonth(now), auditMonth(now - 27648e5)];
		readAudit(db, [...new Set(months)]).then(setRows, () => setRows([]));
	}, []);
	return /* @__PURE__ */ a("section", { children: [/* @__PURE__ */ a("h3", { children: "Moderation log" }), !rows ? /* @__PURE__ */ a("p", {
		class: "muted small",
		children: "Loading…"
	}) : rows.length === 0 ? /* @__PURE__ */ a("p", {
		class: "muted small",
		children: "Nothing in the last two months."
	}) : /* @__PURE__ */ a("ul", {
		class: "audit-list small",
		children: rows.slice(0, 100).map((e, i) => /* @__PURE__ */ a("li", { children: [
			/* @__PURE__ */ a("span", {
				class: "muted",
				children: new Date(e.t).toLocaleString([], {
					dateStyle: "short",
					timeStyle: "short"
				})
			}),
			" ",
			nameOf(e.by),
			" ",
			e.what === "delete" ? `removed a message by ${nameOf(e.of ?? "")}${e.conv && convs.value[e.conv] ? ` in ${convTitle(convs.value[e.conv])}` : ""}` : e.what === "role" ? `set ${nameOf(e.of ?? "")} to ${String(e.detail ?? "")}` : e.what === "group" ? `deleted the group ${String(e.detail ?? "")}` : e.what === "remove" ? `took ${nameOf(e.of ?? "")} out of ${e.conv && convs.value[e.conv] ? convTitle(convs.value[e.conv]) : "a group"}` : e.what === "rename" ? `renamed the group ${String(e.detail ?? "")}` : e.what === "name" ? `set a name for ${givenName(e.of ?? "") || "someone"}: ${String(e.detail ?? "") || "(cleared)"}` : `ran retention (${String(e.detail ?? "")})`
		] }, i))
	})] });
}
export { ringing as A, callsIn as C, joinLink as D, inCall as E, personCallClicked as O, callTarget as S, endLink as T, answerRing as _, addEvent as a, callLine as b, hasConnectors as c, plain as d, prefill as f, CALL_URL as g, startAction as h, actionOpen as i, stopRinging as j, popCall as k, inputOf as l, sendMail as m, CALENDAR as n, addresses as o, runTool as p, MAIL as r, describe as s, AdminPanel as t, listConnectors as u, callClicked as v, endCall as w, callLinked as x, callEvent as y };
