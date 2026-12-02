import { Cn as b64, Dn as unb64, En as seal, Kn as a, On as ulid, Tn as open, ar as bucketPath, cr as y, dr as d, fr as w, ir as bucketId, lr as A, or as emptyBucket, pr as $, sr as isoWeek, tr as classifyLink, ur as T, wn as generateIdentity } from "./app-core-CfNTgd8I.js";
import { n as boot } from "./app-ui-qFIxRESd.js";
import { n as allowed, t as DB_RULES } from "./platform-BxDNVfYQ.js";
// src/spike/checks.ts
var code = (e) => e?.code ?? String(e);
var sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function tryWrite(c, path, body) {
	const db = c.p.caps.db;
	try {
		await db.doc(path).set(body);
		return "ok";
	} catch (e) {
		return code(e);
	}
}
var OTHER_UID = "u_spike_nobody";
var CHECKS = [
	{
		id: "identity",
		title: "Identity",
		what: "user.me() gives an id; names resolve through profiles(); can('data.write'), canEdit(), isOwner() answer.",
		async run(c) {
			const u = c.p.caps.user;
			if (!u) return {
				status: "fail",
				evidence: "claude.use('user') resolved null"
			};
			const [me, can, edit, owner] = await Promise.all([
				u.me(),
				u.can("data.write"),
				u.canEdit(),
				u.isOwner()
			]);
			const prof = me.id ? (await u.profiles([me.id]))[me.id] : void 0;
			const ev = [
				`id: ${me.id ? "present" : "null"}`,
				`own name resolves: ${prof?.name ? "yes" : "no"}`,
				`can("data.write") = ${String(can)}`,
				`canEdit() = ${edit}`,
				`isOwner() = ${owner}`,
				`level used for expectations: ${c.level}`
			].join("\n");
			return {
				status: me.id ? "pass" : "fail",
				evidence: ev
			};
		}
	},
	{
		id: "own-bucket",
		title: "Write and read my own message bucket",
		what: "set() of msg/<me>/b/spike~<week> with a 4,000-character message, read back, and time until the store confirms it.",
		async run(c) {
			const db = c.p.caps.db;
			if (!db) return {
				status: "fail",
				evidence: "claude.use('db') resolved null"
			};
			const wk = isoWeek();
			const id = bucketId("spike", wk);
			const path = bucketPath(c.uid, id);
			const b = emptyBucket("spike", wk);
			const mid = ulid();
			b.msgs[mid] = {
				t: Date.now(),
				text: "x".repeat(3991) + " M0 spike",
				ment: [],
				files: [],
				links: [],
				enc: null,
				ed: null,
				hist: [],
				del: false
			};
			const t0 = performance.now();
			let confirmedMs = -1;
			const done = new Promise((resolve) => {
				const un = db.doc(path).onSnapshot((s) => {
					if (s.data()?.msgs?.[mid] && !s.metadata.hasPendingWrites && !s.metadata.fromCache) {
						confirmedMs = Math.round(performance.now() - t0);
						un();
						resolve();
					}
				});
				setTimeout(() => {
					un();
					resolve();
				}, 4e4);
			});
			try {
				await c.p.store.writeBucket(c.uid, id, b);
			} catch (e) {
				return {
					status: "fail",
					evidence: `set rejected: ${code(e)}`
				};
			}
			const writeMs = Math.round(performance.now() - t0);
			await done;
			const ok = (await db.doc(path).get()).data()?.msgs?.[mid]?.text.length === 4e3;
			return {
				status: ok && confirmedMs >= 0 ? "pass" : "fail",
				evidence: `set resolved after ${writeMs} ms\nconfirmed snapshot after ${confirmedMs < 0 ? "none within 40 s" : confirmedMs + " ms"}\nread back 4,000-char text: ${ok ? "yes" : "no"}\npath: msg/<me>/b/${id}`
			};
		}
	},
	{
		id: "foreign-write",
		title: "Write into someone else's message bucket",
		what: "set() of msg/u_spike_nobody/b/… must be refused for a Contributor and allowed for an Editor or the owner (admin moderation).",
		second: "Run this as a Contributor: it must show the write refused.",
		async run(c) {
			if (!c.p.caps.db) return {
				status: "fail",
				evidence: "db null"
			};
			const path = bucketPath(OTHER_UID, bucketId("spike", isoWeek()));
			const got = await tryWrite(c, path, {
				ch: "spike",
				wk: isoWeek(),
				v: 1,
				msgs: {},
				rx: {}
			});
			const expectOk = allowed(DB_RULES, path, "write", c.uid, c.level);
			if (got === "ok") await c.p.caps.db.doc(path).delete().catch(() => {});
			return {
				status: got === "ok" === expectOk ? "pass" : "fail",
				evidence: `as ${c.level}: expected ${expectOk ? "allowed" : "refused"}, observed ${got === "ok" ? "allowed (then deleted)" : "refused: " + got}`
			};
		}
	},
	{
		id: "self-coverage",
		title: "Own-subtree rules on every path the app uses",
		what: "Writes under members/, keys/, dms/, spike/ and data/users/ succeed for the viewer's own id; channels/ and ws/ only for admins; the members collection lists my doc.",
		second: "Run as a Contributor: channels/ and ws/ must be refused, the own-subtree paths allowed.",
		async run(c) {
			const db = c.p.caps.db;
			if (!db) return {
				status: "fail",
				evidence: "db null"
			};
			const now = Date.now();
			const paths = [
				[
					`members/${c.uid}`,
					{
						joinedAt: now,
						lastSeenAt: now,
						spike: true
					},
					false
				],
				[
					`members/${c.uid}/p/profile`,
					{
						joinedAt: now,
						lastSeenAt: now,
						notify: {
							default: "mentions",
							perCh: {}
						}
					},
					false
				],
				[
					`keys/${c.uid}/k/spike`,
					{
						alg: "ECDH-P256",
						spike: true,
						createdAt: now
					},
					true
				],
				[
					`dms/${c.uid}/d/dm_spike`,
					{
						members: [c.uid],
						createdBy: c.uid,
						createdAt: now
					},
					true
				],
				[
					`data/users/${c.uid}/state`,
					{
						lastRead: {},
						drafts: {}
					},
					false
				],
				[
					`channels/c_spike`,
					{
						name: "spike",
						createdBy: c.uid,
						createdAt: now,
						kind: "public"
					},
					true
				],
				[
					`ws/spike`,
					{
						name: "spike",
						createdAt: now
					},
					true
				]
			];
			const lines = [];
			let allMatch = true;
			for (const [path, body, cleanup] of paths) {
				const got = await tryWrite(c, path, body);
				const exp = allowed(DB_RULES, path, "write", c.uid, c.level);
				const match = got === "ok" === exp;
				allMatch &&= match;
				lines.push(`${match ? "✓" : "✗"} ${path.replace(c.uid, "<me>")}: expected ${exp ? "allowed" : "refused"}, got ${got === "ok" ? "allowed" : got}`);
				if (got === "ok" && cleanup) await db.doc(path).delete().catch(() => {});
			}
			const list = await db.collection("members").get().catch((e) => e);
			if ("docs" in list) {
				const listed = list.docs.some((d) => d.id === c.uid);
				lines.push(`${listed ? "✓" : "✗"} collection("members") lists my doc (${list.size} members listed)`);
				allMatch &&= listed;
			} else {
				lines.push(`✗ collection("members").get() rejected: ${list.code}`);
				allMatch = false;
			}
			return {
				status: allMatch ? "pass" : "fail",
				evidence: lines.join("\n")
			};
		}
	},
	{
		id: "room",
		title: "Presence and the ping topic",
		what: "room.presence() sets my state, onPeers lists me, and an emit on the 'ping' topic (opened to Contributors) echoes back.",
		second: "Both accounts open the page: each must see the other in 'People here now', and typing must show on the other side within 2 s.",
		async run(c) {
			const room = c.p.caps.room;
			if (!room) return {
				status: "fail",
				evidence: "claude.use('room') resolved null"
			};
			let peers = 0;
			const unP = room.onPeers((ch) => peers = ch.peers.length);
			await room.presence({
				status: "online",
				ch: "spike",
				typingIn: null,
				ts: Date.now()
			});
			const t0 = performance.now();
			let echoMs = -1;
			let emitErr = "";
			const unT = room.on("ping", (m) => {
				if (m.sameTab && echoMs < 0) echoMs = Math.round(performance.now() - t0);
			});
			await room.emit("ping", {
				target: "*",
				at: Date.now()
			}).catch((e) => emitErr = code(e));
			await sleep(3e3);
			unT();
			unP();
			return {
				status: room.connected() && echoMs >= 0 && peers >= 1 ? "pass" : "fail",
				evidence: `connected: ${room.connected()}\npeers seen: ${peers} (me included)\nping emit: ${emitErr || "ok"}; echo after ${echoMs < 0 ? "none in 3 s" : echoMs + " ms"}`
			};
		}
	},
	{
		id: "assets",
		title: "Upload files",
		what: "assets.upload() of a small PNG and a text file, then fetch each back from /_blob/<id>. Type and size guards refuse .docx and files over 20 MiB before upload.",
		second: "A Contributor runs this (Contributor uploads need {assets:{upload:'interact'}}), then the other account must see the files under 'Files from others'.",
		async run(c) {
			const f = c.p.files;
			if (!f) return {
				status: "fail",
				evidence: "claude.use('assets') resolved null for this viewer"
			};
			const lines = [];
			const ids = [];
			const png = await tinyPng();
			for (const [blob, type, label] of [[
				png,
				"image/png",
				"PNG"
			], [
				new Blob(["RoomTalk M0 spike text file\n"], { type: "text/plain" }),
				"text/plain",
				"text"
			]]) try {
				const r = await f.upload(blob, type);
				ids.push(r.id);
				const back = await fetch(f.url(r.id)).then((x) => x.blob()).catch(() => null);
				lines.push(`✓ ${label}: id ${r.id.length} chars, ${r.size} bytes, ${r.type}; fetched back ${back ? back.size + " bytes" : "FAILED"}`);
			} catch (e) {
				lines.push(`✗ ${label}: ${code(e)} ${e.message ?? ""}`);
			}
			const guards = [
				guardFile("report.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", 1e3),
				guardFile("big.pdf", "application/pdf", 22020096),
				guardFile("ok.pdf", "application/pdf", 19922944)
			];
			lines.push(`guards: .docx -> ${guards[0] ?? "allowed"}; 21 MiB pdf -> ${guards[1] ?? "allowed"}; 19 MiB pdf -> ${guards[2] ?? "allowed"}`);
			c.remember({ assets: ids });
			return {
				status: ids.length === 2 && guards[0] !== null && guards[1] !== null && guards[2] === null && !lines.some((l) => l.includes("FAILED")) ? "pass" : "fail",
				evidence: lines.join("\n")
			};
		}
	},
	{
		id: "crypto",
		title: "DM encryption in the frame",
		what: "WebCrypto ECDH P-256 + HKDF + AES-KW + AES-GCM round trip; keys stored at keys/<me>/k/pub and data/users/<me>/keys; a sealed test DM for every member with a key.",
		second: "After both accounts run this, each must show 'decrypted' for the other's test DM in 'Encrypted test DMs'.",
		async run(c) {
			const db = c.p.caps.db;
			if (!globalThis.crypto?.subtle) return {
				status: "fail",
				evidence: "crypto.subtle missing"
			};
			const lines = [];
			const a = await generateIdentity();
			const b = await generateIdentity();
			const s = await seal({ text: "hello" }, {
				u_a: a.pub,
				u_b: b.pub
			});
			const ra = await open(s, "u_a", a.priv);
			const rb = await open(s, "u_b", b.priv);
			lines.push(`round trip for 2 recipients: ${ra.text === "hello" && rb.text === "hello" ? "ok" : "MISMATCH"}`);
			const ctBytes = unb64(s.ct);
			ctBytes[0] = ctBytes[0] ^ 1;
			const tampered = {
				...s,
				ct: b64(ctBytes)
			};
			const tamperRejected = await open(tampered, "u_a", a.priv).then(() => false, () => true);
			lines.push(`tampered ciphertext rejected: ${tamperRejected}`);
			if (!db) return {
				status: "fail",
				evidence: lines.concat("db null: keys not stored").join("\n")
			};
			const mine = await ensureKeys(c);
			lines.push(`my key pair: ${mine.created ? "created and stored" : "loaded from data/users/<me>/keys"}`);
			const keys = await db.collection("keys").get();
			const recipients = { [c.uid]: mine.kp.pub };
			for (const d of keys.docs) {
				if (d.id === c.uid) continue;
				const jwk = (await db.doc(`keys/${d.id}/k/pub`).get()).data()?.jwk;
				if (jwk) recipients[d.id] = jwk;
			}
			const dm = await seal({ text: `M0 test DM sealed at ${(/* @__PURE__ */ new Date()).toISOString()}` }, recipients);
			const self = await open(dm, c.uid, mine.kp.priv);
			lines.push(`test DM sealed for ${Object.keys(recipients).length} member(s); I can open it: ${self.text.startsWith("M0") ? "yes" : "no"}`);
			c.remember({ dmTest: dm });
			return {
				status: ra.text === "hello" && rb.text === "hello" && tamperRejected && self.text.startsWith("M0") ? "pass" : "fail",
				evidence: lines.join("\n")
			};
		}
	},
	{
		id: "desktop",
		title: "Desktop app notifications and badge",
		what: "desktop.install.state(); in the installed app, a system notification, a Dock/taskbar badge and a tray item.",
		second: "Install from the Claude desktop app, minimise it, and have the other account post a ping: a notification must appear.",
		async run(c) {
			const d = c.p.caps.desktop;
			if (!d) return {
				status: "manual",
				evidence: "claude.use('desktop') resolved null: open this page in the Claude desktop app to test"
			};
			const state = await d.install.state();
			const members = Object.keys(d).sort().join(", ");
			if (!d.notification) return {
				status: "manual",
				evidence: `install.state() = ${state}\nmembers here: ${members}\n${state === "installed" ? "The app is installed, but this view is not its own window (only `install` is offered outside it). Open RoomTalk from its taskbar or Start menu icon and run this check there." : "Install the app (button above) and run this check inside its own window."}`
			};
			const lines = [`install.state() = ${state}`, `members here: ${members}`];
			if (d.permissions) await d.permissions.state("notifications").then((s) => lines.push(`notifications permission before: ${s}`), (e) => lines.push(`permissions.state: ${code(e)}`));
			await d.notification.show({ body: "RoomTalk M0: test notification" }).then(() => lines.push("notification: shown"), (e) => lines.push(`notification: ${code(e)}`));
			await d.app?.dock.setBadge("3").then((r) => lines.push(`dock badge: ${r}`), (e) => lines.push(`dock badge: ${code(e)}`));
			await d.tray?.set({
				icon: trayIcon(),
				title: "3",
				toolTip: "3 unread (M0 test)",
				iconIsTemplate: false
			}).then((r) => lines.push(`tray: ${r}`), (e) => lines.push(`tray: ${code(e)}`));
			return {
				status: lines.some((l) => l.includes("notification: shown")) ? "pass" : "fail",
				evidence: lines.join("\n")
			};
		}
	},
	{
		id: "sample",
		title: "Ask Claude (sample)",
		what: "A two-sentence summary through sample(), on the viewer's own usage. The first call asks for consent.",
		async run(c) {
			if (!c.p.ai) return {
				status: "fail",
				evidence: "claude.use('sample') resolved null"
			};
			const t0 = performance.now();
			try {
				const s = await c.p.ai.summarize("The night shift logged three alarms on the lift station: a high wet-well level at 01:40 that cleared after the lag pump started, a comms loss to the remote unit for six minutes, and a false float switch alarm traced to a sticky float. Day shift will replace the float and check the radio.");
				return {
					status: s ? "pass" : "fail",
					evidence: `${Math.round(performance.now() - t0)} ms\n${s}`
				};
			} catch (e) {
				return {
					status: "fail",
					evidence: `rejected: ${code(e)} ${e.message ?? ""}`
				};
			}
		}
	},
	{
		id: "downloads",
		title: "Save a file (downloads)",
		what: "downloads.save() of a small JSON file; the viewer confirms the save.",
		async run(c) {
			const d = c.p.caps.downloads;
			if (!d) return {
				status: "fail",
				evidence: "claude.use('downloads') resolved null"
			};
			try {
				return {
					status: "pass",
					evidence: `status: ${(await d.save({
						filename: "claude-messenger-m0.json",
						data: JSON.stringify({
							spike: "downloads",
							at: (/* @__PURE__ */ new Date()).toISOString()
						}, null, 2)
					})).status}`
				};
			} catch (e) {
				return {
					status: "fail",
					evidence: `rejected: ${code(e)}`
				};
			}
		}
	},
	{
		id: "csp",
		title: "Frame blocks outside network",
		what: "A fetch to another host fails (the page's content security policy). Nothing is sent: the request is refused before it leaves.",
		async run() {
			if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) return {
				status: "manual",
				evidence: "skipped on localhost: no artifact frame here, and the test must not send a real request"
			};
			const r = await fetch("https://example.com/", { mode: "no-cors" }).then(() => "reached", (e) => `blocked (${e.name})`);
			return {
				status: r === "reached" ? "fail" : "pass",
				evidence: `fetch https://example.com/ -> ${r}`
			};
		}
	}
];
/** Client-side file guard (SPEC 6.8). Returns an error message or null. */
function guardFile(name, type, size) {
	if (/\.(docx?|xlsx?|pptx?)$/i.test(name) || type.includes("officedocument") || type.includes("msword") || type.includes("ms-excel")) return "Office files can't be uploaded here; share a link or a PDF";
	const cap = type === "image/svg+xml" ? 2097152 : 20971520;
	if (size > cap) return `Files over ${cap / 1024 / 1024} MiB can't be uploaded`;
	return null;
}
async function ensureKeys(c) {
	const db = c.p.caps.db;
	const privDoc = db.doc(`data/users/${c.uid}/keys`);
	const stored = (await privDoc.get()).data();
	if (stored?.privJwk && stored.pubJwk) return {
		kp: {
			priv: stored.privJwk,
			pub: stored.pubJwk
		},
		created: false
	};
	const kp = await generateIdentity();
	await privDoc.set({
		privJwk: kp.priv,
		pubJwk: kp.pub,
		createdAt: Date.now()
	});
	await db.doc(`keys/${c.uid}`).set({
		hasKey: true,
		createdAt: Date.now()
	});
	await db.doc(`keys/${c.uid}/k/pub`).set({
		alg: "ECDH-P256",
		jwk: kp.pub,
		createdAt: Date.now()
	});
	return {
		kp,
		created: true
	};
}
async function tinyPng() {
	const cv = document.createElement("canvas");
	cv.width = cv.height = 32;
	const g = cv.getContext("2d");
	g.fillStyle = "#2f6f8f";
	g.fillRect(0, 0, 32, 32);
	g.fillStyle = "#ffffff";
	g.fillRect(8, 8, 16, 16);
	return new Promise((r) => cv.toBlob((b) => r(b), "image/png"));
}
function trayIcon() {
	const cv = document.createElement("canvas");
	cv.width = cv.height = 32;
	const g = cv.getContext("2d");
	g.fillStyle = "#2f6f8f";
	g.beginPath();
	g.arc(16, 16, 14, 0, Math.PI * 2);
	g.fill();
	return cv.toDataURL("image/png");
}
/** Build a PDF of about `bytes` (a valid one-page PDF padded with comment lines). */
function paddedPdf(bytes) {
	const head = "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\n";
	const tail = `xref\n0 4\n0000000000 65535 f \n0000000009 00000 n \n0000000052 00000 n \n0000000101 00000 n \ntrailer<</Size 4/Root 1 0 R>>\nstartxref\n164\n%%EOF\n`;
	const line = "%" + "0".repeat(1022) + "\n";
	const n = Math.max(0, Math.floor((bytes - 164 - tail.length) / line.length));
	const parts = [head, tail];
	const chunk = line.repeat(1024);
	for (let i = 0; i < Math.floor(n / 1024); i++) parts.push(chunk);
	parts.push(line.repeat(n % 1024));
	return new Blob(parts, { type: "application/pdf" });
}
/** Fill the db with ~240 KB documents until a cap rejects, then delete them. */
async function probeDbSize(c, onProgress, maxDocs = 400) {
	const db = c.p.caps.db;
	const filler = "z".repeat(245760);
	let n = 0;
	let stop = "";
	while (n < maxDocs) {
		let tries = 0;
		for (;;) try {
			await db.doc(`spikefill/f${n}`).set({
				n,
				at: Date.now(),
				pad: filler
			});
			break;
		} catch (e) {
			const k = code(e);
			if (k === "resource_exhausted" && tries++ < 5) {
				await sleep(2e3 * tries);
				continue;
			}
			stop = `${k}: ${e.message ?? ""}`;
			break;
		}
		if (stop) break;
		n++;
		onProgress(n, n * filler.length);
	}
	let deleted = 0;
	for (let i = 0; i <= n; i++) await db.doc(`spikefill/f${i}`).delete().then(() => deleted++, () => {});
	const mb = (n * filler.length / 1024 / 1024).toFixed(1);
	return {
		status: stop.startsWith("quota_exceeded") ? "pass" : "partial",
		evidence: `wrote ${n} docs of 240 KiB (${mb} MiB) before: ${stop || "reached the probe limit of " + maxDocs + " docs"}\ndeleted ${deleted} probe docs afterwards`
	};
}
// src/spike/Relay.tsx
var OUTBOX_KEY = "cm-relay-outbox";
var MAX_TEXT = 4e3;
var PROBE_SIZES = [
	1e3,
	16e3,
	64e3,
	256e3,
	1e6
];
function loadOutbox() {
	try {
		const raw = localStorage.getItem(OUTBOX_KEY);
		const v = raw ? JSON.parse(raw) : [];
		return Array.isArray(v) ? v.filter((p) => typeof p?.id === "string" && typeof p?.text === "string") : [];
	} catch {
		return [];
	}
}
function saveOutbox(posts) {
	try {
		localStorage.setItem(OUTBOX_KEY, JSON.stringify(posts));
	} catch {}
}
var newId = () => `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
var errCode = (e) => e?.code ?? e?.message ?? String(e);
function Relay({ ctx }) {
	const { p, uid, level } = ctx;
	const room = p.caps.room;
	const db = p.caps.db;
	const canStore = level === "owner" || level === "admin";
	const [text, setText] = d("");
	const [outbox, setOutbox] = d(loadOutbox);
	const [stored, setStored] = d([]);
	const [log, setLog] = d([]);
	const [relayOnline, setRelayOnline] = d(false);
	const [names, setNames] = d({});
	const outboxRef = T(outbox);
	outboxRef.current = outbox;
	const note = (s) => setLog((l) => [`${(/* @__PURE__ */ new Date()).toLocaleTimeString()} ${s}`, ...l].slice(0, 12));
	const setBox = (next) => {
		setOutbox(next);
		saveOutbox(next);
	};
	A(() => {
		if (!db) return;
		return db.collection("relay").orderBy("storedAt", "desc").limit(30).onSnapshot((s) => setStored(s.docs), (e) => note(`reading relay/ failed: ${e.code}`));
	}, [db]);
	const senderKey = stored.map((d) => d.data()?.by ?? "").join(",");
	A(() => {
		const ids = [...new Set(stored.map((d) => d.data()?.by).filter(Boolean))];
		if (ids.length === 0) return;
		p.identity.profiles(ids).then((ps) => setNames(Object.fromEntries(Object.entries(ps).map(([id, v]) => [id, v.name]))), () => {});
	}, [senderKey]);
	A(() => {
		if (!room) return;
		if (canStore) room.presence({ relay: true }).catch(() => {});
		const check = () => setRelayOnline(room.peers().some((x) => !x.sameTab && x.presence?.relay === true));
		check();
		return room.onPeers(check);
	}, [room, canStore]);
	A(() => {
		if (!room || !db || !canStore) return;
		const onPost = (m) => {
			if (m.sameTab || !m.by) return;
			const d = m.data;
			if (!d || typeof d.id !== "string" || !/^[A-Za-z0-9]{6,40}$/.test(d.id) || typeof d.text !== "string") return;
			if (d.text.length === 0 || d.text.length > MAX_TEXT) return;
			const ref = db.doc(`relay/${d.id}`);
			ref.get().then((s) => {
				if (s.exists) return;
				return ref.set({
					by: m.by,
					guest: m.guest,
					text: d.text,
					sentAt: typeof d.sentAt === "number" ? d.sentAt : null,
					storedAt: Date.now(),
					storedBy: uid
				});
			}).then(() => room.emit("ack", {
				id: d.id,
				to: m.by
			}), (e) => note(`could not store a post: ${errCode(e)}`)).catch(() => {});
		};
		const onProbe = (m) => {
			if (m.sameTab || !m.by) return;
			const d = m.data;
			const got = typeof d?.pad === "string" ? d.pad.length : -1;
			note(`size probe heard: ${got} characters (sender said ${d?.size})`);
			db.doc(`relayprobe/${m.by}`).get().then((s) => {
				const prev = s.data()?.heard ?? [];
				return db.doc(`relayprobe/${m.by}`).set({
					heard: [...prev, got].slice(-20),
					guest: m.guest,
					at: Date.now()
				});
			}).catch(() => {});
		};
		const u1 = room.on("post", onPost);
		const u2 = room.on("probe", onProbe);
		return () => {
			u1();
			u2();
		};
	}, [
		room,
		db,
		canStore
	]);
	A(() => {
		if (!room) return;
		return room.on("ack", (m) => {
			const d = m.data;
			if (!d?.id || d.to !== uid) return;
			if (!outboxRef.current.some((x) => x.id === d.id)) return;
			setBox(outboxRef.current.filter((x) => x.id !== d.id));
			note(`stored and acknowledged: ${d.id}`);
		});
	}, [room]);
	A(() => {
		if (!room || !relayOnline) return;
		const flush = () => {
			for (const post of outboxRef.current) room.emit("post", post).catch((e) => note(`send failed: ${errCode(e)}`));
		};
		flush();
		const t = setInterval(() => outboxRef.current.length > 0 && flush(), 5e3);
		return () => clearInterval(t);
	}, [room, relayOnline]);
	const send = () => {
		const t = text.trim();
		if (!t || t.length > MAX_TEXT) return;
		const post = {
			id: newId(),
			text: t,
			sentAt: Date.now()
		};
		setBox([...outboxRef.current, post]);
		setText("");
		if (room && relayOnline) room.emit("post", post).catch((e) => note(`send failed: ${errCode(e)}`));
		else note("no relay online: kept in this browser's outbox");
	};
	const probe = async () => {
		if (!room) return;
		for (const size of PROBE_SIZES) await room.emit("probe", {
			size,
			pad: "x".repeat(size)
		}).then(() => note(`size probe ${size}: sent`), (e) => note(`size probe ${size}: refused (${errCode(e)})`));
	};
	const [callProbe, setCallProbe] = d("");
	const probeCalls = async () => {
		const lines = [`in the installed app's window: ${p.caps.desktop?.notification ? "yes" : "no"}`];
		const media = navigator.mediaDevices;
		lines.push(`navigator.mediaDevices: ${media ? "present" : "absent"}`);
		for (const [label, c] of [["microphone", { audio: true }], ["camera", { video: true }]]) {
			if (!media?.getUserMedia) {
				lines.push(`${label}: getUserMedia absent`);
				continue;
			}
			try {
				const s = await media.getUserMedia(c);
				lines.push(`${label}: allowed (${s.getTracks().length} track)`);
				s.getTracks().forEach((t) => t.stop());
			} catch (e) {
				lines.push(`${label}: ${e?.name ?? "error"}: ${e?.message ?? String(e)}`);
			}
		}
		try {
			const pc = new RTCPeerConnection();
			pc.createDataChannel("probe");
			const offer = await pc.createOffer();
			await pc.setLocalDescription(offer);
			await new Promise((r) => setTimeout(r, 1500));
			const cands = (pc.localDescription?.sdp.match(/a=candidate/g) ?? []).length;
			lines.push(`RTCPeerConnection: created, offer made, ${cands} candidate(s) gathered`);
			pc.close();
		} catch (e) {
			lines.push(`RTCPeerConnection: ${e?.name ?? "error"}: ${e?.message ?? String(e)}`);
		}
		const out = lines.join("\n");
		setCallProbe(out);
		const post = {
			id: newId(),
			text: `[call probe]\n${out}`,
			sentAt: Date.now()
		};
		if (canStore && db) db.doc(`relay/${post.id}`).set({
			by: uid,
			guest: false,
			text: post.text,
			sentAt: post.sentAt,
			storedAt: Date.now(),
			storedBy: uid
		}).catch(() => {});
		else setBox([...outboxRef.current, post]);
	};
	const fmt = (ms) => typeof ms === "number" ? new Date(ms).toLocaleTimeString() : "?";
	return /* @__PURE__ */ a("section", {
		class: "panel",
		"aria-label": "Posting through a relay",
		children: [
			/* @__PURE__ */ a("h2", { children: "Posting through a relay" }),
			/* @__PURE__ */ a("p", {
				class: "muted",
				children: "For people who can read but not save. Your post goes through the room to an open page that can save (the owner's), which stores it and confirms. Unconfirmed posts wait in this browser and are resent when a relay is online."
			}),
			/* @__PURE__ */ a("p", {
				class: "status-line",
				children: [
					canStore ? "This page is a relay: it stores posts it hears." : relayOnline ? "A relay is online." : "No relay online right now.",
					" ",
					"Waiting to be stored from this browser: ",
					/* @__PURE__ */ a("strong", { children: outbox.length })
				]
			}),
			/* @__PURE__ */ a("label", {
				class: "field",
				children: [/* @__PURE__ */ a("span", { children: "Test post (made-up text only)" }), /* @__PURE__ */ a("textarea", {
					rows: 2,
					maxLength: MAX_TEXT,
					value: text,
					onInput: (e) => setText(e.target.value)
				})]
			}),
			/* @__PURE__ */ a("div", {
				class: "actions",
				children: [
					/* @__PURE__ */ a("button", {
						class: "primary",
						onClick: send,
						disabled: !room || !text.trim(),
						children: "Send through relay"
					}),
					/* @__PURE__ */ a("button", {
						onClick: probe,
						disabled: !room,
						children: "Send size probe"
					}),
					/* @__PURE__ */ a("button", {
						onClick: probeCalls,
						children: "Check calls (microphone, camera, peer connection)"
					})
				]
			}),
			callProbe && /* @__PURE__ */ a("pre", {
				class: "evidence",
				children: callProbe
			}),
			log.length > 0 && /* @__PURE__ */ a("pre", {
				class: "evidence",
				children: log.join("\n")
			}),
			/* @__PURE__ */ a("h3", { children: "Stored posts" }),
			stored.length === 0 ? /* @__PURE__ */ a("p", {
				class: "muted small",
				children: "None yet."
			}) : /* @__PURE__ */ a("ul", {
				class: "cards",
				children: stored.map((d) => {
					const v = d.data() ?? {};
					const by = v.by;
					return /* @__PURE__ */ a("li", {
						class: "card",
						children: [/* @__PURE__ */ a("span", {
							class: "small muted",
							children: [
								by === uid ? "You" : names[by] || "Someone",
								v.guest ? " (guest)" : "",
								" · sent ",
								fmt(v.sentAt),
								" · stored ",
								fmt(v.storedAt)
							]
						}), /* @__PURE__ */ a("span", { children: String(v.text ?? "") })]
					}, d.id);
				})
			})
		]
	});
}
// src/spike/SpikeApp.tsx
var results = y({});
var extras = y({});
var STATUS_LABEL = {
	idle: "Not run",
	running: "Running",
	pass: "Pass",
	fail: "Fail",
	partial: "Partial",
	manual: "Needs setup"
};
function useNames(p, ids) {
	const [names, setNames] = d({});
	const key = ids.slice().sort().join(",");
	A(() => {
		if (!p || ids.length === 0) return;
		let live = true;
		p.identity.profiles(ids).then((ps) => live && setNames(Object.fromEntries(Object.entries(ps).map(([id, v]) => [id, v.name]))));
		return () => {
			live = false;
		};
	}, [p, key]);
	return names;
}
var nameOf = (names, id, meUid) => id && id === meUid ? `${names[id] || "You"} (you)` : id && names[id] || "Someone";
function SpikeApp() {
	const [p, setP] = d(null);
	const [kind, setKind] = d("loading");
	const [me, setMe] = d(null);
	const [slow, setSlow] = d(false);
	const saveTimer = T(null);
	A(() => {
		const t = setTimeout(() => setSlow(true), 1e4);
		boot().then(async ({ platform, kind }) => {
			clearTimeout(t);
			setKind(kind);
			setP(platform);
			if (!platform) return;
			const u = platform.caps.user;
			const uid = await platform.identity.me();
			if (!uid || !u) return;
			const [owner, edit, can] = await Promise.all([
				u.isOwner(),
				u.canEdit(),
				u.can("data.write")
			]);
			setMe({
				uid,
				level: owner ? "owner" : edit ? "admin" : can ? "admin" : "interact"
			});
			const db = platform.caps.db;
			if (!db) return;
			const doc = db.doc(`members/${uid}`);
			const prev = (await doc.get().catch(() => null))?.data() ?? {};
			await doc.set({
				...prev,
				joinedAt: prev.joinedAt ?? Date.now(),
				lastSeenAt: Date.now()
			}).catch(() => {});
			const body = (await db.doc(`spike/${uid}`).get().catch(() => null))?.data();
			if (body?.results) results.value = body.results;
			if (body) extras.value = Object.fromEntries(Object.entries(body).filter(([k]) => k !== "results"));
		});
		return () => clearTimeout(t);
	}, []);
	const persist = () => {
		if (!p?.caps.db || !me) return;
		if (saveTimer.current) clearTimeout(saveTimer.current);
		saveTimer.current = setTimeout(() => {
			p.caps.db.doc(`spike/${me.uid}`).set({
				...extras.value,
				at: Date.now(),
				level: me.level,
				results: results.value
			}).catch(() => {});
		}, 800);
	};
	const ctx = w(() => p && me ? {
		p,
		uid: me.uid,
		level: me.level,
		remember: (patch) => {
			extras.value = {
				...extras.value,
				...patch
			};
		}
	} : null, [p, me]);
	const run = async (id) => {
		const check = CHECKS.find((c) => c.id === id);
		if (!check?.run || !ctx) return;
		results.value = {
			...results.value,
			[id]: {
				status: "running",
				evidence: "",
				at: Date.now()
			}
		};
		let r;
		try {
			r = await check.run(ctx);
		} catch (e) {
			r = {
				status: "fail",
				evidence: `threw: ${e?.message ?? String(e)}`
			};
		}
		results.value = {
			...results.value,
			[id]: {
				...r,
				at: Date.now()
			}
		};
		persist();
	};
	const runAll = async () => {
		for (const c of CHECKS) if (c.run && c.id !== "downloads" && c.id !== "sample" && c.id !== "desktop") await run(c.id);
	};
	const record = (id, r) => {
		results.value = {
			...results.value,
			[id]: {
				...r,
				at: Date.now()
			}
		};
		persist();
	};
	if (kind === "loading") return /* @__PURE__ */ a("main", {
		class: "shell",
		children: /* @__PURE__ */ a("p", {
			class: "muted",
			children: slow ? "Can't reach the workspace yet. Check your connection; this page keeps trying." : "Connecting to the workspace…"
		})
	});
	if (kind === "none" || !p) return /* @__PURE__ */ a("main", {
		class: "shell",
		children: [/* @__PURE__ */ a("h1", { children: "RoomTalk" }), /* @__PURE__ */ a("p", { children: "Open this page inside Claude. It needs the artifact runtime to store messages." })]
	});
	return /* @__PURE__ */ a("main", {
		class: "shell",
		children: [
			/* @__PURE__ */ a("header", {
				class: "top",
				children: [/* @__PURE__ */ a("div", { children: [
					/* @__PURE__ */ a("p", {
						class: "eyebrow",
						children: "Milestone M0 · platform spikes"
					}),
					/* @__PURE__ */ a("h1", { children: "RoomTalk test bench" }),
					/* @__PURE__ */ a("p", {
						class: "lede",
						children: "Each check below exercises one thing the chat app depends on. Run them, then open the page from a second account to finish the checks marked “needs a second account”. Results are saved for this artifact so Claude can read them back."
					})
				] }), /* @__PURE__ */ a("dl", {
					class: "who",
					children: [
						/* @__PURE__ */ a("div", { children: [/* @__PURE__ */ a("dt", { children: "Runtime" }), /* @__PURE__ */ a("dd", { children: kind === "shim" ? "Local shim (localhost)" : "Claude artifact" })] }),
						/* @__PURE__ */ a("div", { children: [/* @__PURE__ */ a("dt", { children: "Your level" }), /* @__PURE__ */ a("dd", { children: me ? me.level : "no identity" })] }),
						/* @__PURE__ */ a("div", { children: [/* @__PURE__ */ a("dt", { children: "Capabilities" }), /* @__PURE__ */ a("dd", {
							class: "caps",
							children: Object.entries(p.caps).map(([k, v]) => /* @__PURE__ */ a("span", {
								class: `cap ${v ? "on" : "off"}`,
								title: v ? "available" : "resolved null",
								children: k
							}, k))
						})] })
					]
				})]
			}),
			/* @__PURE__ */ a("div", {
				class: "notice",
				role: "note",
				children: "No passwords or network addresses in this workspace, test messages included."
			}),
			!me && /* @__PURE__ */ a("div", {
				class: "banner",
				children: "This view has no identity, so nothing can be written. You need Contributor access to post."
			}),
			/* @__PURE__ */ a("section", {
				class: "checks",
				"aria-label": "Checks",
				children: [/* @__PURE__ */ a("div", {
					class: "row-head",
					children: [/* @__PURE__ */ a("h2", { children: "Checks" }), /* @__PURE__ */ a("div", {
						class: "actions",
						children: [/* @__PURE__ */ a("button", {
							class: "primary",
							onClick: runAll,
							disabled: !ctx,
							children: "Run all automatic checks"
						}), /* @__PURE__ */ a(CopyResults, {})]
					})]
				}), /* @__PURE__ */ a("ol", {
					class: "list",
					children: CHECKS.map((c) => {
						const r = results.value[c.id];
						const st = r?.status ?? "idle";
						return /* @__PURE__ */ a("li", {
							class: "check",
							children: [
								/* @__PURE__ */ a("div", {
									class: "check-head",
									children: [
										/* @__PURE__ */ a("span", {
											class: `pill ${st}`,
											children: STATUS_LABEL[st]
										}),
										/* @__PURE__ */ a("h3", { children: c.title }),
										c.run && /* @__PURE__ */ a("button", {
											onClick: () => run(c.id),
											disabled: !ctx || st === "running",
											children: r ? "Run again" : "Run"
										})
									]
								}),
								/* @__PURE__ */ a("p", {
									class: "what",
									children: c.what
								}),
								c.second && /* @__PURE__ */ a("p", {
									class: "second",
									children: ["Needs a second account: ", c.second]
								}),
								r?.evidence && /* @__PURE__ */ a("pre", {
									class: "evidence",
									children: r.evidence
								})
							]
						}, c.id);
					})
				})]
			}),
			ctx && /* @__PURE__ */ a(Relay, { ctx }),
			ctx && /* @__PURE__ */ a(Together, {
				ctx,
				record
			}),
			ctx && /* @__PURE__ */ a(Inbox, {
				ctx,
				record
			}),
			/* @__PURE__ */ a(LinkLab, { record }),
			ctx && /* @__PURE__ */ a(Files, {
				ctx,
				record
			}),
			ctx && (me?.level === "owner" || me?.level === "admin") && /* @__PURE__ */ a(SizeProbe, {
				ctx,
				record
			}),
			ctx && /* @__PURE__ */ a(Install, { ctx }),
			ctx && /* @__PURE__ */ a(Cleanup, { ctx })
		]
	});
}
function CopyResults() {
	const [done, setDone] = d("");
	const copy = () => {
		const md = Object.entries(results.value).map(([id, r]) => `### ${id}: ${r.status}\n\n\`\`\`\n${r.evidence}\n\`\`\``).join("\n\n");
		navigator.clipboard.writeText(md).then(() => setDone("Copied"), () => setDone("Copy refused here; Claude can read the saved results instead"));
	};
	return /* @__PURE__ */ a($, { children: [/* @__PURE__ */ a("button", {
		onClick: copy,
		children: "Copy results as Markdown"
	}), done && /* @__PURE__ */ a("span", {
		class: "muted small",
		children: done
	})] });
}
function Together({ ctx, record }) {
	const { p, uid } = ctx;
	const db = p.caps.db;
	const room = p.caps.room;
	const [members, setMembers] = d([]);
	const [spikes, setSpikes] = d([]);
	const [peers, setPeers] = d([]);
	const [heard, setHeard] = d([]);
	const [dmOpen, setDmOpen] = d({});
	const lastPing = T({});
	const typingTimer = T(null);
	A(() => {
		if (!db) return;
		const un1 = db.collection("members").onSnapshot((s) => {
			setMembers(s.docs);
			for (const d of s.docs) {
				if (d.id === uid) continue;
				const at = d.data()?.pingAt;
				if (at && lastPing.current[d.id] !== void 0 && lastPing.current[d.id] !== at) {
					const ms = Date.now() - at;
					setHeard((h) => [`database ping from another member after ${ms} ms (includes clock skew)`, ...h].slice(0, 8));
					record("live-db", {
						status: ms < 35e3 ? "pass" : "fail",
						evidence: `another member's write reached this page after ${ms} ms (sender clock vs mine)`
					});
				}
				if (at) lastPing.current[d.id] = at;
			}
		}, (e) => setHeard((h) => [`members listener ended: ${e.code}`, ...h]));
		const un2 = db.collection("spike").onSnapshot((s) => setSpikes(s.docs), () => {});
		return () => {
			un1();
			un2();
		};
	}, [db]);
	A(() => {
		if (!room) return;
		const un1 = p.presence.onPeers((ps) => setPeers(ps));
		p.presence.set({
			status: "online",
			ch: "spike",
			typingIn: null,
			ts: Date.now()
		});
		const un2 = room.on("ping", (m) => {
			if (m.sameTab) return;
			const at = m.data?.at ?? 0;
			const ms = Date.now() - at;
			setHeard((h) => [`room ping from a peer after ${ms} ms`, ...h].slice(0, 8));
			record("live-room", {
				status: "pass",
				evidence: `room ping from another ${m.isMe ? "tab of mine" : "member"} heard after ${ms} ms (clock skew included); guest: ${m.guest}`
			});
			const n = p.caps.desktop?.notification;
			if (n && (document.hidden || !document.hasFocus())) n.show({ body: "Room ping from another member" }).then(() => setHeard((h) => ["notification shown for a ping heard while hidden", ...h].slice(0, 8)), (e) => setHeard((h) => [`notification failed: ${e?.code ?? String(e)}`, ...h].slice(0, 8)));
		});
		return () => {
			un1();
			un2();
		};
	}, [room]);
	A(() => {
		if (!db) return;
		const todo = spikes.filter((d) => d.id !== uid && d.data()?.dmTest);
		if (todo.length === 0) return;
		(async () => {
			const { kp } = await ensureKeys(ctx);
			const out = {};
			for (const d of todo) {
				const s = d.data().dmTest;
				if (!s.keys[uid]) {
					out[d.id] = "not addressed to me (run the encryption check on their side again after mine)";
					continue;
				}
				out[d.id] = await open(s, uid, kp.priv).then((x) => `decrypted: “${x.text}”`, () => "FAILED to decrypt");
			}
			setDmOpen(out);
			const vals = Object.values(out);
			if (vals.some((v) => v.startsWith("decrypted"))) record("dm-cross", {
				status: vals.some((v) => v.startsWith("FAILED")) ? "fail" : "pass",
				evidence: vals.join("\n")
			});
		})();
	}, [spikes]);
	const names = useNames(p, w(() => [.../* @__PURE__ */ new Set([
		...members.map((m) => m.id),
		...spikes.map((s) => s.id),
		...peers.map((x) => x.uid).filter((x) => !!x)
	])], [
		members,
		spikes,
		peers
	]));
	const pingDb = async () => {
		if (!db) return;
		const doc = db.doc(`members/${uid}`);
		const cur = (await doc.get()).data() ?? {};
		await doc.set({
			...cur,
			pingAt: Date.now(),
			lastSeenAt: Date.now()
		}).catch((e) => setHeard((h) => [`ping write refused: ${e.code}`, ...h]));
	};
	const onType = () => {
		p.presence.set({
			status: "online",
			ch: "spike",
			typingIn: "spike",
			ts: Date.now()
		});
		if (typingTimer.current) clearTimeout(typingTimer.current);
		typingTimer.current = setTimeout(() => p.presence.set({
			status: "online",
			ch: "spike",
			typingIn: null,
			ts: Date.now()
		}), 4e3);
	};
	return /* @__PURE__ */ a("section", {
		class: "panel",
		"aria-label": "With others",
		children: [
			/* @__PURE__ */ a("h2", { children: "With others" }),
			/* @__PURE__ */ a("p", {
				class: "muted",
				children: "Open this page from a second account (or a second tab on localhost) to see these fill in."
			}),
			/* @__PURE__ */ a("div", {
				class: "grid2",
				children: [/* @__PURE__ */ a("div", { children: [
					/* @__PURE__ */ a("h3", { children: "Members who opened the app" }),
					/* @__PURE__ */ a("ul", {
						class: "people",
						children: [members.map((m) => {
							const d = m.data();
							return /* @__PURE__ */ a("li", { children: [/* @__PURE__ */ a("span", { children: nameOf(names, m.id, uid) }), /* @__PURE__ */ a("span", {
								class: "muted small",
								children: d?.lastSeenAt ? new Date(d.lastSeenAt).toLocaleString() : ""
							})] }, m.id);
						}), members.length === 0 && /* @__PURE__ */ a("li", {
							class: "muted",
							children: "Nobody yet."
						})]
					}),
					/* @__PURE__ */ a("button", {
						onClick: pingDb,
						disabled: !db,
						children: "Ping everyone through the database"
					})
				] }), /* @__PURE__ */ a("div", { children: [
					/* @__PURE__ */ a("h3", { children: "People here now" }),
					/* @__PURE__ */ a("ul", {
						class: "people",
						children: [peers.map((x) => /* @__PURE__ */ a("li", { children: [
							/* @__PURE__ */ a("span", {
								class: `dot ${x.presence.status === "away" ? "away" : "on"}`,
								"aria-hidden": "true"
							}),
							/* @__PURE__ */ a("span", { children: nameOf(names, x.uid, uid) }),
							x.presence.typingIn ? /* @__PURE__ */ a("span", {
								class: "typing",
								children: "typing…"
							}) : null
						] }, x.peer)), peers.length === 0 && /* @__PURE__ */ a("li", {
							class: "muted",
							children: room ? "Waiting for the room…" : "Presence is not available in this view."
						})]
					}),
					/* @__PURE__ */ a("label", {
						class: "field",
						children: [/* @__PURE__ */ a("span", { children: "Type here to show “typing…” to others" }), /* @__PURE__ */ a("input", {
							id: "typing-probe",
							type: "text",
							onInput: onType,
							placeholder: "Test text only"
						})]
					}),
					/* @__PURE__ */ a("button", {
						onClick: () => p.presence.ping("*"),
						disabled: !room,
						children: "Ping everyone through the room"
					})
				] })]
			}),
			heard.length > 0 && /* @__PURE__ */ a($, { children: [/* @__PURE__ */ a("h3", { children: "Heard" }), /* @__PURE__ */ a("pre", {
				class: "evidence",
				children: heard.join("\n")
			})] }),
			/* @__PURE__ */ a("h3", { children: "Encrypted test DMs from others" }),
			/* @__PURE__ */ a("ul", {
				class: "people",
				children: [Object.entries(dmOpen).map(([id, v]) => /* @__PURE__ */ a("li", { children: [/* @__PURE__ */ a("span", { children: nameOf(names, id, uid) }), /* @__PURE__ */ a("span", {
					class: "small",
					children: v
				})] }, id)), Object.keys(dmOpen).length === 0 && /* @__PURE__ */ a("li", {
					class: "muted",
					children: "None yet. Both accounts run “DM encryption in the frame”."
				})]
			}),
			/* @__PURE__ */ a("h3", { children: "Files from others" }),
			/* @__PURE__ */ a("div", {
				class: "thumbs",
				children: spikes.filter((d) => d.id !== uid).flatMap((d) => (d.data()?.assets ?? []).map((a) => ({
					a,
					by: d.id
				}))).map(({ a: a$1, by }) => /* @__PURE__ */ a("figure", { children: [/* @__PURE__ */ a("img", {
					src: p.files ? p.files.url(a$1) : `/_blob/${a$1}`,
					alt: "",
					width: 48,
					height: 48,
					onError: (e) => e.currentTarget.alt = "not an image"
				}), /* @__PURE__ */ a("figcaption", {
					class: "small",
					children: [
						/* @__PURE__ */ a("a", {
							href: `/_blob/${a$1}`,
							target: "_blank",
							rel: "noopener",
							children: "Open"
						}),
						" ",
						"· ",
						nameOf(names, by, uid)
					]
				})] }, a$1))
			})
		]
	});
}
function Inbox({ ctx, record }) {
	const db = ctx.p.caps.db;
	const [docs, setDocs] = d([]);
	A(() => {
		if (!db) return;
		return db.collection("inbox").onSnapshot((s) => {
			setDocs(s.docs);
			const via = s.docs.filter((d) => d.data()?.via === "claude");
			if (via.length) record("claude-write", {
				status: "pass",
				evidence: `${via.length} inbox doc(s) written by Claude from outside the page are readable here`
			});
		}, () => {});
	}, [db]);
	return /* @__PURE__ */ a("section", {
		class: "panel",
		"aria-label": "Posts from Claude",
		children: [
			/* @__PURE__ */ a("h2", { children: "Posts written by Claude from elsewhere" }),
			/* @__PURE__ */ a("p", {
				class: "muted",
				children: "Claude in a chat or in Claude Code can write cards to inbox/ in this artifact's database. They appear here live."
			}),
			/* @__PURE__ */ a("ul", {
				class: "cards",
				children: [docs.map((d) => {
					const v = d.data() ?? {};
					const url = typeof v.url === "string" && v.url.startsWith("https://") ? v.url : null;
					return /* @__PURE__ */ a("li", {
						class: "card",
						children: [
							/* @__PURE__ */ a("span", {
								class: "pill manual",
								children: String(v.kind ?? "post")
							}),
							/* @__PURE__ */ a("strong", { children: String(v.title ?? "Untitled") }),
							/* @__PURE__ */ a("span", { children: String(v.desc ?? "") }),
							url && /* @__PURE__ */ a("a", {
								href: url,
								target: "_blank",
								rel: "noopener",
								children: "Open in Claude"
							}),
							/* @__PURE__ */ a("span", {
								class: "muted small",
								children: ["via ", String(v.via ?? "?")]
							})
						]
					}, d.id);
				}), docs.length === 0 && /* @__PURE__ */ a("li", {
					class: "muted",
					children: "Nothing yet."
				})]
			})
		]
	});
}
function LinkLab({ record }) {
	const [text, setText] = d("");
	const rows = text.split(/\s+/).filter(Boolean).map((u) => ({
		u,
		c: classifyLink(u)
	}));
	const save = () => record("link-patterns", {
		status: rows.length && rows.every((r) => r.c) ? "pass" : "partial",
		evidence: rows.map((r) => `${r.c ? r.c.kind : "not recognised"}: ${shape(r.u)}`).join("\n")
	});
	return /* @__PURE__ */ a("section", {
		class: "panel",
		"aria-label": "Claude link patterns",
		children: [
			/* @__PURE__ */ a("h2", { children: "Claude link patterns" }),
			/* @__PURE__ */ a("p", {
				class: "muted",
				children: "Paste a real shared chat link, an artifact link and a Claude Doc link from this account, one per line. Only the link shape is saved."
			}),
			/* @__PURE__ */ a("label", {
				class: "field",
				children: [/* @__PURE__ */ a("span", { children: "Links" }), /* @__PURE__ */ a("textarea", {
					id: "link-lab",
					rows: 4,
					value: text,
					onInput: (e) => setText(e.currentTarget.value),
					placeholder: "https://claude.ai/share/…"
				})]
			}),
			rows.length > 0 && /* @__PURE__ */ a("table", {
				class: "tbl",
				children: [/* @__PURE__ */ a("thead", { children: /* @__PURE__ */ a("tr", { children: [/* @__PURE__ */ a("th", { children: "Link shape" }), /* @__PURE__ */ a("th", { children: "Detected as" })] }) }), /* @__PURE__ */ a("tbody", { children: rows.map((r, i) => /* @__PURE__ */ a("tr", { children: [/* @__PURE__ */ a("td", {
					class: "mono",
					children: shape(r.u)
				}), /* @__PURE__ */ a("td", { children: r.c ? r.c.label : "Not a Claude link" })] }, i)) })]
			}),
			/* @__PURE__ */ a("button", {
				onClick: save,
				disabled: rows.length === 0,
				children: "Record these results"
			})
		]
	});
}
/** A link with its ids masked, e.g. https://claude.ai/share/<id>. */
function shape(u) {
	try {
		const x = new URL(u);
		return `${x.origin}${x.pathname.replace(/[A-Za-z0-9_-]{12,}/g, "<id>")}`;
	} catch {
		return "(not a URL)";
	}
}
function Files({ ctx, record }) {
	const f = ctx.p.files;
	const [msg, setMsg] = d("");
	const up = async (blob, name, type) => {
		const bad = guardFile(name, type, blob.size);
		if (bad) {
			setMsg(bad);
			return;
		}
		if (!f) return;
		setMsg(`Uploading ${name} (${(blob.size / 1024 / 1024).toFixed(1)} MiB)…`);
		const t0 = performance.now();
		try {
			const r = await f.upload(blob, type);
			const s = `${name}: uploaded ${(r.size / 1024 / 1024).toFixed(1)} MiB as ${r.type} in ${Math.round(performance.now() - t0)} ms`;
			setMsg(s);
			ctx.remember({ assets: [...extras.value.assets ?? [], r.id] });
			record("assets-large", {
				status: "pass",
				evidence: s
			});
		} catch (e) {
			const s = `${name}: ${e.code ?? "error"} ${e.message ?? ""}`;
			setMsg(s);
			record("assets-large", {
				status: "fail",
				evidence: s
			});
		}
	};
	return /* @__PURE__ */ a("section", {
		class: "panel",
		"aria-label": "Large files",
		children: [
			/* @__PURE__ */ a("h2", { children: "Large and unusual files" }),
			!f && /* @__PURE__ */ a("p", {
				class: "muted",
				children: "Uploads are not available to you in this view."
			}),
			/* @__PURE__ */ a("div", {
				class: "actions",
				children: [
					/* @__PURE__ */ a("button", {
						disabled: !f,
						onClick: () => up(paddedPdf(19922944), "m0-19mib.pdf", "application/pdf"),
						children: "Upload a generated 19 MiB PDF"
					}),
					/* @__PURE__ */ a("button", {
						onClick: () => up(paddedPdf(22020096), "m0-21mib.pdf", "application/pdf"),
						children: "Try a 21 MiB PDF"
					}),
					/* @__PURE__ */ a("label", {
						class: "file",
						children: [/* @__PURE__ */ a("span", { children: "Pick a file" }), /* @__PURE__ */ a("input", {
							id: "file-pick",
							type: "file",
							onChange: (e) => {
								const file = e.currentTarget.files?.[0];
								if (file) up(file, file.name, file.type || "application/octet-stream");
							}
						})]
					})
				]
			}),
			msg && /* @__PURE__ */ a("p", {
				class: "status-line",
				children: msg
			})
		]
	});
}
function SizeProbe({ ctx, record }) {
	const [typed, setTyped] = d("");
	const [prog, setProg] = d("");
	const [busy, setBusy] = d(false);
	const go = async () => {
		setBusy(true);
		const r = await probeDbSize(ctx, (n, b) => setProg(`${n} documents, ${(b / 1024 / 1024).toFixed(1)} MiB written`));
		record("db-size", r);
		setProg(r.evidence);
		setBusy(false);
		setTyped("");
	};
	return /* @__PURE__ */ a("section", {
		class: "panel danger",
		"aria-label": "Database size probe",
		children: [
			/* @__PURE__ */ a("h2", { children: "Database size probe (admins)" }),
			/* @__PURE__ */ a("p", { children: "Writes 240 KiB test documents until the platform refuses one, up to 400 (about 94 MiB), then deletes them. Real messages are not touched, but other people may get quota errors while it runs. Type FILL to start." }),
			/* @__PURE__ */ a("div", {
				class: "actions",
				children: [/* @__PURE__ */ a("input", {
					id: "fill-confirm",
					type: "text",
					value: typed,
					onInput: (e) => setTyped(e.currentTarget.value),
					"aria-label": "Type FILL to confirm"
				}), /* @__PURE__ */ a("button", {
					class: "warn",
					disabled: typed !== "FILL" || busy,
					onClick: go,
					children: "Run the size probe"
				})]
			}),
			prog && /* @__PURE__ */ a("pre", {
				class: "evidence",
				children: prog
			})
		]
	});
}
function Install({ ctx }) {
	const d$1 = ctx.p.desktop;
	const [state, setState] = d("");
	A(() => {
		d$1?.installState().then(setState, () => {});
	}, [d$1]);
	if (state !== "available") return null;
	return /* @__PURE__ */ a("section", {
		class: "panel",
		children: [
			/* @__PURE__ */ a("h2", { children: "Desktop app" }),
			/* @__PURE__ */ a("p", { children: "Install this page as its own app to test notifications and the tray badge." }),
			/* @__PURE__ */ a("button", {
				onClick: () => d$1.install().then(setState),
				children: "Install as desktop app"
			})
		]
	});
}
function Cleanup({ ctx }) {
	const [msg, setMsg] = d("");
	const [armed, setArmed] = d(false);
	const db = ctx.p.caps.db;
	const go = async () => {
		if (!db) return;
		const all = [
			...(await db.collection(`msg/${ctx.uid}/b`).where("ch", "==", "spike").get().catch(() => null))?.docs.map((d) => `msg/${ctx.uid}/b/${d.id}`) ?? [],
			`members/${ctx.uid}/p/profile`,
			`keys/${ctx.uid}/k/spike`,
			`spike/${ctx.uid}`
		];
		let n = 0;
		for (const p of all) await db.doc(p).delete().then(() => n++, () => {});
		results.value = {};
		extras.value = {};
		setMsg(`Removed ${n} test documents. Your membership, keys and uploaded files are kept.`);
		setArmed(false);
	};
	return /* @__PURE__ */ a("section", {
		class: "panel",
		children: [
			/* @__PURE__ */ a("h2", { children: "Clean up" }),
			/* @__PURE__ */ a("p", {
				class: "muted",
				children: "Removes your spike bucket, test profile and saved results. Keeps your membership and DM keys."
			}),
			!armed ? /* @__PURE__ */ a("button", {
				onClick: () => setArmed(true),
				children: "Remove my test data…"
			}) : /* @__PURE__ */ a("div", {
				class: "actions",
				children: [/* @__PURE__ */ a("button", {
					class: "warn",
					onClick: go,
					children: "Yes, remove it"
				}), /* @__PURE__ */ a("button", {
					onClick: () => setArmed(false),
					children: "Keep it"
				})]
			}),
			msg && /* @__PURE__ */ a("p", {
				class: "status-line",
				children: msg
			})
		]
	});
}
export { SpikeApp as t };
