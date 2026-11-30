import { $t as roleOf, An as measure, At as nameOf, Bn as a, Bt as peerHooks, Dn as auditMonth, En as appendAudit, Kn as MAX_FILE, Kt as presenceExtra, Mn as runRetention, Nn as staleBuckets, On as dayStart, Pn as y, Tn as allBuckets, Tt as me, V as adminDb, Wt as platform, Xn as isId, Y as canSend, Yt as relayOnline, an as setPresence, cr as $, en as roomHooks, et as convTitle, gt as handleAs, ht as givenName, ir as A, it as database, jn as readAudit, jt as names, kn as exportMarkdown, ln as submit, or as d, pt as exportChats, tt as convs, wn as DOC_LIMIT, xn as ulid, yt as isLeader } from "./app-core-BFrS30rA.js";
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
// src/app/files.ts
var DOC_RAW = 18e4;
var PIECE_RAW = 1500;
var PIECE_ROOM = 2400;
var MAX_RELAYED = 5242880;
var uploads = y({});
function setUpload(u, id) {
	const { [id]: _drop, ...rest } = uploads.value;
	uploads.value = u ? {
		...rest,
		[id]: u
	} : rest;
}
function toB64(bytes) {
	let s = "";
	for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
	return btoa(s);
}
function fromB64(b64) {
	const s = atob(b64);
	const out = new Uint8Array(s.length);
	for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
	return out;
}
function cleanName(name) {
	return name.replace(/[\u0000-\u001f\u007f/\\]/g, "_").trim().slice(-120) || "file";
}
var fileMode = y("auto");
function readFileMode(v) {
	const m = v?.mode;
	fileMode.value = m === "assets" || m === "db" ? m : "auto";
}
/** Admins with a store page set where files go; everyone reads it (meta/files). */
async function setFileMode(mode) {
	const db = database();
	if (!db || !me.value?.canStore) return "Only the owner or an Editor can change this.";
	try {
		await db.doc("meta/files").set({
			mode,
			by: me.value.uid,
			at: Date.now()
		});
		fileMode.value = mode;
		return "";
	} catch (e) {
		return `Couldn't save (${e?.code ?? "error"}).`;
	}
}
var watchT = setInterval(() => {
	const db = database();
	if (!db) return;
	clearInterval(watchT);
	db.doc("meta/files").onSnapshot((s) => readFileMode(s.data()), () => {});
}, 500);
/** How full Claude's file storage is for this artifact, for the admin page. */
async function assetUsage() {
	const a = platform()?.caps.assets;
	if (!a) return null;
	try {
		return (await a.list()).usage;
	} catch {
		return null;
	}
}
/** Types Claude's file storage takes and serves as they are, by file name extension. */
var ASSET_TYPES = {
	png: "image/png",
	jpg: "image/jpeg",
	jpeg: "image/jpeg",
	gif: "image/gif",
	webp: "image/webp",
	mp4: "video/mp4",
	webm: "video/webm",
	pdf: "application/pdf",
	woff2: "font/woff2",
	woff: "font/woff",
	ttf: "font/ttf",
	otf: "font/otf",
	csv: "text/csv",
	md: "text/markdown",
	json: "application/json",
	txt: "text/plain"
};
/** Base64 text is a third bigger, and an asset holds 20 MiB. */
var MAX_WRAPPED = 15728640;
function assetTypeOf(name, mime) {
	const t = ASSET_TYPES[(name.match(/\.([A-Za-z0-9]+)$/)?.[1] ?? "").toLowerCase()];
	return t && (mime === t || mime === "" || t === "image/jpeg" && mime === "image/jpg") ? t : null;
}
/** Should this chat's files go to assets? */
function assetsFor(conv) {
	if (fileMode.value === "db") return false;
	if (fileMode.value === "assets") return true;
	const c = convs.value[conv];
	return !!c && c.members.every((u) => names.value[u] && !names.value[u].guest);
}
async function storeAsset(assets, name, mime, bytes) {
	const t = assetTypeOf(name, mime);
	if (!t && bytes.length > MAX_WRAPPED) return null;
	const blob = t ? new Blob([bytes], { type: t }) : new Blob([toB64(bytes)], { type: "text/plain" });
	try {
		const r = await assets.upload(blob, { type: t ?? "text/plain" });
		return t ? { asset: r.id } : {
			asset: r.id,
			wrap: "b64"
		};
	} catch {
		return null;
	}
}
async function storeBytes(db, id, by, conv, name, mime, bytes) {
	const assets = platform()?.caps.assets;
	const put = assets && assetsFor(conv) ? await storeAsset(assets, name, mime, bytes) : null;
	if (put) {
		const ref = {
			id,
			name,
			mime: mime.slice(0, 100) || "application/octet-stream",
			size: bytes.length,
			parts: 0,
			...put
		};
		await db.doc(`f/${id}`).set({
			...ref,
			by,
			conv,
			t: Date.now()
		});
		return ref;
	}
	const parts = Math.max(1, Math.ceil(bytes.length / DOC_RAW));
	for (let k = 0; k < parts; k++) await db.doc(`fc/${id}.${k}`).set({ d: toB64(bytes.subarray(k * DOC_RAW, (k + 1) * DOC_RAW)) });
	const ref = {
		id,
		name,
		mime: mime.slice(0, 100) || "application/octet-stream",
		size: bytes.length,
		parts
	};
	await db.doc(`f/${id}`).set({
		...ref,
		by,
		conv,
		t: Date.now()
	});
	return ref;
}
/** Share a file in a conversation. */
async function sendFile(conv, file) {
	const me$1 = me.value;
	if (!me$1) return;
	const id = ulid();
	const name = cleanName(file.name);
	const limit = me$1.canStore ? MAX_FILE : MAX_RELAYED;
	if (file.size > limit) {
		setUpload({
			id,
			conv,
			name,
			size: file.size,
			done: 0,
			err: `Too big: the limit is ${fmtSize(limit)}${me$1.canStore ? "" : " for files sent through the owner's page"}.`
		}, id);
		return;
	}
	const bytes = new Uint8Array(await file.arrayBuffer());
	setUpload({
		id,
		conv,
		name,
		size: bytes.length,
		done: 0
	}, id);
	if (me$1.canStore) {
		const db = database();
		if (!db) return;
		try {
			const ref = await storeBytes(db, id, me$1.uid, conv, name, file.type, bytes);
			setUpload({
				id,
				conv,
				name,
				size: bytes.length,
				done: bytes.length
			}, id);
			submit({
				type: "post",
				id,
				conv,
				text: "",
				t: Date.now(),
				file: ref
			});
			setTimeout(() => setUpload(null, id), 1500);
		} catch (e) {
			setUpload({
				id,
				conv,
				name,
				size: bytes.length,
				done: 0,
				err: `Couldn't save (${e?.code ?? "error"}).`
			}, id);
		}
		return;
	}
	queueRelayed({
		id,
		conv,
		name,
		mime: file.type,
		bytes
	});
}
function dismissUpload(id) {
	setUpload(null, id);
	if (sending?.id === id) nextRelayed();
}
var waiting = [];
var sending = null;
var pump = null;
function queueRelayed(o) {
	const ps = canSend.value === true ? PIECE_ROOM : PIECE_RAW;
	waiting.push({
		...o,
		ps,
		n: Math.max(1, Math.ceil(o.bytes.length / ps)),
		acked: 0,
		next: 0,
		lastProgress: Date.now()
	});
	if (!sending) nextRelayed();
}
function nextRelayed() {
	sending = waiting.shift() ?? null;
	if (pump) clearInterval(pump);
	pump = null;
	if (sending?.ps === PIECE_ROOM) pump = setInterval(emitSome, 250);
	showPiece();
}
function piece(o, i) {
	return {
		f: o.id,
		c: o.conv,
		nm: o.name,
		mt: o.mime.slice(0, 100),
		sz: o.bytes.length,
		ps: o.ps,
		n: o.n,
		i,
		d: toB64(o.bytes.subarray(i * o.ps, (i + 1) * o.ps))
	};
}
function showPiece() {
	const o = sending;
	const up = o && o.ps === PIECE_RAW ? piece(o, o.acked) : null;
	presenceExtra.value = {
		...presenceExtra.value,
		up
	};
	setPresence();
}
var WINDOW = 12;
function emitSome() {
	const o = sending;
	const room = platform()?.caps.room;
	if (!o || !room || !relayOnline.value) return;
	if (Date.now() - o.lastProgress > 3e3) {
		o.next = o.acked;
		o.lastProgress = Date.now();
	}
	for (let k = 0; k < 3 && o.next < o.n && o.next < o.acked + WINDOW; k++) {
		room.emit("post", { up: piece(o, o.next) }).catch(() => {});
		o.next++;
	}
}
function senderHook(ps) {
	const o = sending;
	if (!o) return;
	let got;
	for (const p of ps) {
		if (p.sameTab || p.presence.relay !== true) continue;
		const v = p.presence.rx?.[o.id];
		if (typeof v === "number" || typeof v === "string") got = v;
	}
	const u = uploads.value[o.id];
	if (!u) return;
	if (typeof got === "string") {
		setUpload({
			...u,
			err: got
		}, o.id);
		nextRelayed();
		return;
	}
	const relay = ps.some((p) => !p.sameTab && p.presence.relay === true);
	if (got === void 0) {
		if (u.waiting !== !relay) setUpload({
			...u,
			waiting: !relay
		}, o.id);
		return;
	}
	if (got >= o.n) {
		setUpload({
			...u,
			done: o.bytes.length,
			waiting: false
		}, o.id);
		setTimeout(() => setUpload(null, o.id), 1500);
		nextRelayed();
		return;
	}
	if (got > o.acked) {
		o.acked = got;
		o.lastProgress = Date.now();
		if (o.next < o.acked) o.next = o.acked;
		setUpload({
			...u,
			done: Math.min(o.bytes.length, o.acked * o.ps),
			waiting: false
		}, o.id);
		if (o.ps === PIECE_RAW) showPiece();
	}
}
var incoming = /* @__PURE__ */ new Map();
var rx = {};
function publishRx() {
	const keys = Object.keys(rx).sort().slice(-12);
	presenceExtra.value = {
		...presenceExtra.value,
		rx: Object.fromEntries(keys.map((k) => [k, rx[k]]))
	};
	setPresence();
}
function refuse(id, why) {
	rx[id] = why;
	incoming.delete(id);
	publishRx();
}
/** Take one piece from `by`. True when the held count moved. */
function takePiece(by, up) {
	const id = up.f;
	if (!isId(id) || typeof rx[id] === "string") return false;
	let st = incoming.get(id);
	if (!st) {
		if (rx[id] !== void 0) return false;
		const conv = convs.value[String(up.c)];
		const size = Number(up.sz);
		const ps = Number(up.ps ?? PIECE_RAW);
		const n = Number(up.n);
		if (!conv || !conv.members.includes(by)) {
			refuse(id, "You're not in this conversation.");
			return false;
		}
		if (roleOf(by) === "reader") {
			refuse(id, "You're read-only here; ask an admin to make you a member.");
			return false;
		}
		if (ps !== PIECE_RAW && ps !== PIECE_ROOM || !(size >= 0 && size <= 5242880) || n !== Math.max(1, Math.ceil(size / ps))) {
			refuse(id, `Too big: the limit is ${fmtSize(MAX_RELAYED)}.`);
			return false;
		}
		st = {
			by,
			conv: conv.id,
			name: cleanName(String(up.nm ?? "")),
			mime: String(up.mt ?? ""),
			size,
			ps,
			n,
			pieces: [],
			have: 0,
			saving: false
		};
		incoming.set(id, st);
	}
	const i = up.i;
	if (st.by !== by || st.saving || typeof i !== "number" || !Number.isInteger(i) || i < 0 || i >= st.n || st.pieces[i] || typeof up.d !== "string") return false;
	let bytes;
	try {
		bytes = fromB64(up.d);
	} catch {
		return false;
	}
	if (bytes.length > st.ps) return false;
	st.pieces[i] = bytes;
	const before = st.have;
	while (st.have < st.n && st.pieces[st.have]) st.have++;
	if (st.have === before) return false;
	rx[id] = Math.min(st.have, st.n - 1);
	if (st.have === st.n) finish(id, st);
	return true;
}
function storeHook(ps) {
	if (!isLeader.value) return;
	let changed = false;
	for (const p of ps) {
		if (p.sameTab || !p.by) continue;
		const up = p.presence.up;
		if (up && typeof up === "object" && takePiece(p.by, up)) changed = true;
	}
	if (changed) publishRx();
}
/** Pieces sent as room messages (people at "Can interact" and above). */
function onRoomPiece(by, sameTab, data) {
	if (sameTab || !by || !isLeader.value) return;
	const up = data?.up;
	if (up && typeof up === "object" && takePiece(by, up)) publishRx();
}
async function finish(id, st) {
	st.saving = true;
	const db = database();
	if (!db) return;
	const bytes = new Uint8Array(st.size);
	let o = 0;
	for (const p of st.pieces) {
		if (!p || o + p.length > st.size) return refuse(id, "The file arrived damaged. Try again.");
		bytes.set(p, o);
		o += p.length;
	}
	if (o !== st.size) return refuse(id, "The file arrived damaged. Try again.");
	try {
		const ref = await storeBytes(db, id, st.by, st.conv, st.name, st.mime, bytes);
		await handleAs({
			type: "post",
			id,
			conv: st.conv,
			text: "",
			t: Date.now(),
			file: ref
		}, st.by);
		rx[id] = st.n;
		incoming.delete(id);
		publishRx();
	} catch (e) {
		refuse(id, `Couldn't save (${typeof e === "string" ? e : e?.code ?? "error"}).`);
	}
}
peerHooks.push(senderHook, storeHook);
roomHooks.push(onRoomPiece);
var cache = /* @__PURE__ */ new Map();
/** The file's bytes as a Blob, read from the database. */
function loadFile(f) {
	let p = cache.get(f.id);
	if (!p) {
		p = (async () => {
			if (f.asset) {
				if (!/^[A-Za-z0-9_-]{8,64}$/.test(f.asset)) throw new Error("bad asset id");
				const r = await fetch(`/_blob/${f.asset}`, { credentials: "include" });
				if (!r.ok) throw new Error(`asset ${r.status}`);
				if (f.wrap === "b64") return new Blob([fromB64((await r.text()).trim())], { type: safeMime(f.mime) });
				return new Blob([await r.arrayBuffer()], { type: safeMime(f.mime) });
			}
			const db = database();
			if (!db) throw new Error("no database");
			const parts = [];
			for (let k = 0; k < f.parts; k++) {
				const d = (await db.doc(`fc/${f.id}.${k}`).get()).data()?.d;
				if (typeof d !== "string") throw new Error("missing part");
				parts.push(fromB64(d));
			}
			return new Blob(parts, { type: safeMime(f.mime) });
		})();
		cache.set(f.id, p);
		p.catch(() => cache.delete(f.id));
	}
	return p;
}
/** Only plain image types are shown inline; everything else is a download. */
function isPreviewable(f) {
	return /^image\/(png|jpeg|gif|webp)$/.test(f.mime) && f.size <= 8388608;
}
function safeMime(m) {
	return /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(m) ? m : "application/octet-stream";
}
var ALLOWED = new Set("gif png jpg jpeg webp mp4 webm mov txt json md docx pptx epub csv ttf html svg pdf xlsx zip fig".split(" "));
/** Offer the file to save. Types the platform won't save directly go inside a .zip. */
async function download(f) {
	const dl = platform()?.caps.downloads;
	if (!dl) return "Saving files isn't available in this view.";
	const blob = await loadFile(f);
	const ext = (f.name.match(/\.([A-Za-z0-9]+)$/)?.[1] ?? "").toLowerCase();
	try {
		if (ALLOWED.has(ext)) await dl.save({
			filename: f.name,
			data: blob
		});
		else await dl.save({
			filename: `${f.name}.zip`,
			data: await zipOne(f.name, new Uint8Array(await blob.arrayBuffer()))
		});
		return "";
	} catch (e) {
		const code = e?.code;
		return code === "declined" ? "" : `Couldn't save (${code ?? "error"}).`;
	}
}
function fmtSize(n) {
	if (n < 1024) return `${n} B`;
	if (n < 1048576) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
	return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
var CRC = (() => {
	const t = /* @__PURE__ */ new Uint32Array(256);
	for (let n = 0; n < 256; n++) {
		let c = n;
		for (let k = 0; k < 8; k++) c = c & 1 ? 3988292384 ^ c >>> 1 : c >>> 1;
		t[n] = c >>> 0;
	}
	return t;
})();
function crc32(b) {
	let c = 4294967295;
	for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ c >>> 8;
	return (c ^ 4294967295) >>> 0;
}
async function zipOne(name, data) {
	const fn = new TextEncoder().encode(name);
	const crc = crc32(data);
	const local = /* @__PURE__ */ new DataView(/* @__PURE__ */ new ArrayBuffer(30));
	local.setUint32(0, 67324752, true);
	local.setUint16(4, 20, true);
	local.setUint16(6, 2048, true);
	local.setUint32(14, crc, true);
	local.setUint32(18, data.length, true);
	local.setUint32(22, data.length, true);
	local.setUint16(26, fn.length, true);
	const central = /* @__PURE__ */ new DataView(/* @__PURE__ */ new ArrayBuffer(46));
	central.setUint32(0, 33639248, true);
	central.setUint16(4, 20, true);
	central.setUint16(6, 20, true);
	central.setUint16(8, 2048, true);
	central.setUint32(16, crc, true);
	central.setUint32(20, data.length, true);
	central.setUint32(24, data.length, true);
	central.setUint16(28, fn.length, true);
	const end = /* @__PURE__ */ new DataView(/* @__PURE__ */ new ArrayBuffer(22));
	end.setUint32(0, 101010256, true);
	end.setUint16(8, 1, true);
	end.setUint16(10, 1, true);
	end.setUint32(12, 46 + fn.length, true);
	end.setUint32(16, 30 + fn.length + data.length, true);
	return new Blob([
		local.buffer,
		fn,
		data,
		central.buffer,
		fn,
		end.buffer
	], { type: "application/zip" });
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
export { startAction as S, listConnectors as _, isPreviewable as a, runTool as b, uploads as c, actionOpen as d, addEvent as f, inputOf as g, hasConnectors as h, fmtSize as i, CALENDAR as l, describe as m, dismissUpload as n, loadFile as o, addresses as p, download as r, sendFile as s, AdminPanel as t, MAIL as u, plain as v, sendMail as x, prefill as y };
