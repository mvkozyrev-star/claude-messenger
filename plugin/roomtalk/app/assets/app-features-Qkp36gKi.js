import { Bn as staleBuckets, D as fileMode, Dt as givenName, Fn as dayStart, In as exportMarkdown, It as me, Kn as a, Ln as measure, M as setFileMode, Mn as allBuckets, Nn as appendAudit, O as fmtSize, Pn as auditMonth, Rn as readAudit, Tt as exportChats, Vt as nameOf, cr as y, dr as d, en as platform, et as adminDb, jn as DOC_LIMIT, lr as A, mt as convs, pr as $, pt as convTitle, w as assetUsage, zn as runRetention } from "./app-core-CfNTgd8I.js";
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
export { addEvent as a, hasConnectors as c, plain as d, prefill as f, startAction as h, actionOpen as i, inputOf as l, sendMail as m, CALENDAR as n, addresses as o, runTool as p, MAIL as r, describe as s, AdminPanel as t, listConnectors as u };
