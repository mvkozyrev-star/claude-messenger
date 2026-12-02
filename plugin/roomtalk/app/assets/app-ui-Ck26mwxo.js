import { $ as addMembers, $n as parseQuery, $t as plainText, A as loadFile, At as isOwnerUid, B as customName, Bt as myRole, C as stopRinging, Cn as voiceAsk, Ct as enableNotifications, Dt as givenName, E as download, Et as focusMsg, F as myStatus, Ft as markRead, G as setCustomRingtone, Gn as fromTokens, Gt as notifyPrefs, H as playChime, Ht as names, I as setStatusChoice, It as me, J as soundBlocked, Jn as mentionName, Jt as openConv, K as setMsgSound, Kn as toTokens, Kt as notifyState, L as statusChoice, Lt as mentionsOf, Mn as callsClaude, Mt as leave, N as uploads, Nn as speakable, Nt as loadAllHistory, O as fmtSize, Ot as install, P as STATUS_LABEL, Pt as loadHistory, Q as setInAppOff, Qn as matches, Qt as people, R as statusOf, Rt as messagesOf, S as ringing, Sn as updateTray, St as editMsg, T as dismissUpload, U as previewRingtone, Ut as newerVersion, V as msgSound, Vt as nameOf, W as ringChoice, Wn as activeQuery, Wt as notice, X as inAppOff, Xn as fold, Xt as outbox, Y as inAppCalls, Yn as a, Yt as openDm, Z as inAppPossible, Zn as isEmpty, Zt as peers, _ as endLink, _n as toast, _t as deleteGroup, a as openPicture, an as relayOnline, ar as findLinks, at as canAsk, b as personCallClicked, bn as typing, bt as discard, c as CALL_URL, cn as retry, ct as canRenameGroup, d as callEvent, dn as setChatMode, dr as y, dt as chatMode, en as platform, er as CARD_KINDS, f as callLine, fn as setClaude, fr as A, ft as claudeChat, g as endCall, gn as start, gr as $, gt as current, h as callsIn, hn as setRole, hr as w, ht as createGroup, i as Viewer, in as receiptOf, ir as classifyLink, it as badgeUnread, j as sendFile, jn as MODES, jt as isSoloClaude, k as isPreviewable, kt as installState, l as answerRing, ln as roleOf, lt as carried, m as callTarget, mn as setQuiet, mr as d, mt as convs, n as contacts, nn as reactionsOf, nr as REACTIONS, nt as askClaude, o as InCall, on as removeMember, or as createPlatform, ot as canDeleteGroup, p as callLinked, pn as setNick, pr as T, pt as convTitle, q as setRingChoice, qn as Markdown, qt as openClaudeChat, r as removeContact, rn as ready, rr as ROLES, rt as asking, s as Phone, sn as renameGroup, st as canRemove, t as addContact, tn as post, tr as MAX_TEXT, tt as askAboutMsg, u as callClicked, un as searchQ, ut as catchUp, v as inCall, vn as toggleReact, vt as deleteMsg, wn as missingKeys, wt as encrypts, x as popCall, xn as unreadOf, xt as dmIdWith, y as joinLink, yn as tts, yt as dictation, z as clearCustomRingtone, zt as myConvs } from "./app-core-iGgwm4Kw.js";
import { a as addEvent, c as hasConnectors, d as plain, f as prefill, h as startAction, i as actionOpen, l as inputOf, m as sendMail, n as CALENDAR, o as addresses, p as runTool, r as MAIL, s as describe, t as AdminPanel, u as listConnectors } from "./app-features-Ccqx1YJs.js";
// src/platform/runtime.ts
var CAP_NAMES = [
	"db",
	"user",
	"room",
	"assets",
	"sample",
	"downloads",
	"desktop",
	"dictation",
	"tts",
	"mcp"
];
/** Resolve every capability once. Each may be null: design for absence. */
async function loadCaps(rt) {
	const values = await Promise.all(CAP_NAMES.map((n) => rt.use(n).catch(() => null)));
	const out = {};
	CAP_NAMES.forEach((n, i) => out[n] = values[i] ?? null);
	return out;
}
// src/platform/boot.ts
/** Inside Claude: the real runtime. On localhost dev: the shim. Else: nothing. */
async function boot() {
	const w = globalThis;
	if (w.claude?.use) return {
		platform: createPlatform(await loadCaps(w.claude)),
		kind: "claude"
	};
	return {
		platform: null,
		kind: "none"
	};
}
// src/app/App.tsx
mentionName.of = nameOf;
mentionName.isMe = (u) => u === me.value?.uid;
/** This Messenger's own address in Claude. A page cannot ask the platform for it, so it is written into the
*  page's `cm-config` tag when the copy is set up (see kit/SETUP.md). Empty until then. */
var ARTIFACT_URL = (() => {
	try {
		const c = JSON.parse(document.getElementById("cm-config")?.textContent ?? "{}");
		return typeof c.url === "string" && /^https:\/\/claude\.ai\/artifact\/[A-Za-z0-9_-]{6,64}$/.test(c.url) ? c.url : "";
	} catch {
		return "";
	}
})();
/** A page on the call site that forwards to the artifact. Inside the Claude app a direct link to the
*  artifact only reloads it; this one is an ordinary web link, so it opens in the browser. */
var SHARE_PAGE = ARTIFACT_URL && CALL_URL ? `${new URL("share.html", CALL_URL).href}#${ARTIFACT_URL.split("/").pop()}` : ARTIFACT_URL;
function App() {
	A(() => {
		const t = setTimeout(() => ready.value === "loading" && (ready.value = "slow"), 1e4);
		boot().then(({ platform }) => {
			clearTimeout(t);
			if (!platform) {
				ready.value = "no-runtime";
				return;
			}
			start(platform);
		});
		return () => clearTimeout(t);
	}, []);
	A(() => {
		const f = () => current.value && !document.hidden && markRead(current.value);
		window.addEventListener("focus", f);
		document.addEventListener("visibilitychange", f);
		return () => {
			window.removeEventListener("focus", f);
			document.removeEventListener("visibilitychange", f);
		};
	}, []);
	A(() => {
		updateTray();
		const n = badgeUnread.value;
		document.title = n > 0 ? `(${n}) RoomTalk` : "RoomTalk";
	}, [badgeUnread.value]);
	const r = ready.value;
	if (r !== "ok") return /* @__PURE__ */ a("div", {
		class: "center",
		children: [/* @__PURE__ */ a("h1", { children: "RoomTalk" }), /* @__PURE__ */ a("p", {
			class: "muted",
			children: [
				r === "loading" && "Connecting…",
				r === "slow" && "Still connecting. If this doesn't change, reload the page.",
				r === "no-runtime" && "Open this inside Claude to use it.",
				r === "no-identity" && "Sign in to Claude to chat. Ask the person who shared this link to give you access."
			]
		})]
	});
	const cur = current.value ? convs.value[current.value] : void 0;
	const searching = searchQ.value.trim() !== "";
	return /* @__PURE__ */ a("div", {
		class: `app ${cur || searching ? "has-conv" : ""}`,
		children: [
			/* @__PURE__ */ a(Sidebar, {}),
			searching ? /* @__PURE__ */ a(SearchView, {}) : cur ? /* @__PURE__ */ a(ConvView, { conv: cur }, cur.id) : /* @__PURE__ */ a(Welcome, {}),
			/* @__PURE__ */ a(Toast, {}),
			/* @__PURE__ */ a(Ring, {}),
			/* @__PURE__ */ a(InCall, {}),
			/* @__PURE__ */ a(Viewer, {}),
			actionOpen.value?.kind === "any" && /* @__PURE__ */ a(ConnectorDialog, {}, `any${actionOpen.value.conv}${actionOpen.value.title}`),
			actionOpen.value && actionOpen.value.kind !== "any" && /* @__PURE__ */ a(ActionDialog, {}, `${actionOpen.value.kind}${actionOpen.value.conv}${actionOpen.value.title}`)
		]
	});
}
function Avatar({ uid, size = 28 }) {
	const n = names.value[uid ?? ""];
	const label = (n?.name || "?").trim().slice(0, 1).toUpperCase();
	return /* @__PURE__ */ a("span", {
		class: "avatar",
		style: {
			width: `${size}px`,
			height: `${size}px`,
			background: n?.color || "var(--avatar)"
		},
		"aria-hidden": "true",
		children: label
	});
}
function online(uid) {
	return statusOf(uid) !== "offline";
}
/** A person's status as a coloured dot. */
function StatusDot({ uid }) {
	const st = statusOf(uid);
	return /* @__PURE__ */ a("span", {
		class: `dot st-${st}`,
		role: "img",
		"aria-label": STATUS_LABEL[st],
		title: STATUS_LABEL[st]
	});
}
function Sidebar() {
	const [dialog, setDialog] = d(null);
	const reader = myRole.value === "reader";
	const [shareUrl, setShareUrl] = d(null);
	A(() => {
		const typing = (el) => el instanceof HTMLElement && !!el.closest("input, textarea, select, [contenteditable]");
		const onPaste = (e) => {
			if (typing(e.target) || reader) return;
			const url = findLinks(e.clipboardData?.getData("text") ?? "")[0];
			if (url && classifyLink(url)) {
				e.preventDefault();
				setShareUrl(url);
			}
		};
		const onDragOver = (e) => {
			if (!typing(e.target) && e.dataTransfer?.types.includes("text/uri-list")) e.preventDefault();
		};
		const onDrop = (e) => {
			if (typing(e.target) || reader) return;
			const raw = e.dataTransfer?.getData("text/uri-list") || e.dataTransfer?.getData("text") || "";
			const url = findLinks(raw)[0];
			if (url && classifyLink(url)) {
				e.preventDefault();
				setShareUrl(url);
			}
		};
		window.addEventListener("paste", onPaste);
		window.addEventListener("dragover", onDragOver);
		window.addEventListener("drop", onDrop);
		return () => {
			window.removeEventListener("paste", onPaste);
			window.removeEventListener("dragover", onDragOver);
			window.removeEventListener("drop", onDrop);
		};
	}, [reader]);
	const uid = me.value.uid;
	const everyone = w(() => {
		const ids = /* @__PURE__ */ new Set([...Object.keys(people.value), ...peers.value.map((p) => p.uid).filter((x) => !!x)]);
		ids.delete(uid);
		return [...ids].sort((a, b) => Number(online(b)) - Number(online(a)) || nameOf(a).localeCompare(nameOf(b)));
	}, [
		people.value,
		peers.value,
		names.value
	]);
	const find = nameFilter(searchQ.value);
	const groups = myConvs.value.filter((c) => c.kind === "group" && c.id !== claudeChat.value?.id && nameHas(convTitle(c), find));
	const dms = myConvs.value.filter((c) => c.kind === "dm" && nameHas(convTitle(c), find));
	return /* @__PURE__ */ a("aside", {
		class: "side",
		"aria-label": "Conversations",
		children: [
			/* @__PURE__ */ a("header", {
				class: "side-head",
				children: [
					/* @__PURE__ */ a("div", {
						class: "brand",
						children: [
							/* @__PURE__ */ a("span", {
								class: "brand-mark",
								"aria-hidden": "true",
								children: "◆"
							}),
							"RoomTalk",
							/* @__PURE__ */ a("span", {
								class: "version",
								title: "This page's version of RoomTalk",
								children: ["v", 57]
							})
						]
					}),
					newerVersion.value > 0 && /* @__PURE__ */ a("p", {
						class: "update-note",
						role: "status",
						children: [
							"Version ",
							newerVersion.value,
							" is out. Reload this browser tab (F5) to get it; calls and other new features may not work until then."
						]
					}),
					/* @__PURE__ */ a("div", {
						class: "me",
						children: [
							/* @__PURE__ */ a(Avatar, {
								uid,
								size: 24
							}),
							/* @__PURE__ */ a("span", {
								class: "grow",
								children: nameOf(uid)
							}),
							/* @__PURE__ */ a(PersonMenu, { u: uid }),
							/* @__PURE__ */ a(MyStatus, {})
						]
					})
				]
			}),
			/* @__PURE__ */ a("div", {
				class: "search-box",
				children: /* @__PURE__ */ a("input", {
					type: "search",
					placeholder: "Search chats, people and messages",
					"aria-label": "Search chats, people and messages",
					value: searchQ.value,
					onInput: (e) => searchQ.value = e.target.value,
					onKeyDown: (e) => e.key === "Escape" && (searchQ.value = "")
				})
			}),
			/* @__PURE__ */ a(SystemBar, {}),
			/* @__PURE__ */ a("div", {
				class: "side-actions",
				children: [
					!reader && /* @__PURE__ */ a("button", {
						class: "primary",
						onClick: () => setDialog("group"),
						children: "New group"
					}),
					!reader && /* @__PURE__ */ a("button", {
						onClick: () => setDialog("dm"),
						children: "New message"
					}),
					!reader && /* @__PURE__ */ a("button", {
						onClick: () => setShareUrl(""),
						children: "Share a Claude link"
					})
				]
			}),
			/* @__PURE__ */ a("nav", {
				class: "side-lists",
				children: [
					/* @__PURE__ */ a(ConvList, {
						fold: "groups",
						title: "Groups",
						items: groups,
						empty: find ? "No group by that name." : "No groups yet.",
						find
					}),
					/* @__PURE__ */ a(ConvList, {
						fold: "dms",
						title: "Direct messages",
						items: dms,
						empty: find ? "No direct message by that name." : "No direct messages yet.",
						find
					}),
					/* @__PURE__ */ a(PeopleLists, {
						everyone: find ? everyone.filter((u) => nameHas(nameOf(u), find)) : everyone,
						reader,
						find,
						onInvite: () => setDialog("invite")
					})
				]
			}),
			/* @__PURE__ */ a("footer", {
				class: "side-foot",
				children: /* @__PURE__ */ a(SettingsMenu, { onPick: setDialog })
			}),
			dialog === "group" && /* @__PURE__ */ a(NewGroup, {
				people: everyone,
				onClose: () => setDialog(null)
			}),
			dialog === "dm" && /* @__PURE__ */ a(NewDm, {
				people: everyone,
				onClose: () => setDialog(null)
			}),
			dialog === "invite" && /* @__PURE__ */ a(Invite, { onClose: () => setDialog(null) }),
			dialog === "notify" && /* @__PURE__ */ a(NotifySettings, { onClose: () => setDialog(null) }),
			shareUrl !== null && /* @__PURE__ */ a(ShareLink, {
				start: shareUrl,
				onClose: () => setShareUrl(null)
			}),
			dialog === "admin" && /* @__PURE__ */ a(Dialog, {
				title: "Admin",
				onClose: () => setDialog(null),
				children: /* @__PURE__ */ a(AdminPanel, {})
			})
		]
	});
}
/** Your own status: what it is now, and Online (automatic) / Away / Busy. */
function MyStatus() {
	const st = myStatus.value;
	return /* @__PURE__ */ a("label", {
		class: `my-status st-text st-${st}`,
		title: "Your status",
		children: [/* @__PURE__ */ a("span", {
			class: `dot st-${st}`,
			"aria-hidden": "true"
		}), /* @__PURE__ */ a("select", {
			"aria-label": "Your status",
			value: statusChoice.value,
			onChange: (e) => setStatusChoice(e.target.value),
			children: [
				/* @__PURE__ */ a("option", {
					value: "auto",
					children: "Online"
				}),
				/* @__PURE__ */ a("option", {
					value: "away",
					children: "Away"
				}),
				/* @__PURE__ */ a("option", {
					value: "busy",
					children: "Busy"
				})
			]
		})]
	});
}
/** One person in the sidebar: status, name, and their buttons. */
function PersonRow({ u, reader, children }) {
	return /* @__PURE__ */ a("li", {
		class: "side-row",
		children: [/* @__PURE__ */ a("button", {
			class: "side-item",
			disabled: reader && !convs.value[dmIdWith(u)],
			onClick: () => openConv(openDm(u)),
			children: [
				/* @__PURE__ */ a(StatusDot, { uid: u }),
				/* @__PURE__ */ a("span", {
					class: "grow",
					children: nameOf(u)
				}),
				roleOf(u) !== "member" && /* @__PURE__ */ a("span", {
					class: "tag",
					children: roleLabel(roleOf(u))
				}),
				names.value[u]?.guest && /* @__PURE__ */ a("span", {
					class: "tag",
					children: "guest"
				})
			]
		}), children]
	});
}
/** @Claude, always the first contact: opens your own chat with Claude. */
function ClaudeRow() {
	const c = claudeChat.value;
	const n = c ? unreadOf(c.id) : 0;
	return /* @__PURE__ */ a("ul", {
		class: "side-list",
		children: /* @__PURE__ */ a("li", {
			class: "side-row",
			children: /* @__PURE__ */ a("button", {
				class: `side-item ${c && current.value === c.id ? "active" : ""} ${n ? "unread" : ""}`,
				title: "Your own chat with Claude. To bring Claude into another chat, use Add Claude there, or type @Claude.",
				onClick: () => openConv(openClaudeChat()),
				children: [
					/* @__PURE__ */ a("span", {
						class: "ai-dot",
						"aria-hidden": "true",
						children: "✨"
					}),
					/* @__PURE__ */ a("span", {
						class: "grow",
						children: "@Claude"
					}),
					n > 0 && /* @__PURE__ */ a("span", {
						class: "badge",
						children: n
					})
				]
			})
		})
	});
}
/** Contacts (people you chat with, and people you added), then everyone else who has the page. */
function PeopleLists({ everyone, reader, find, onInvite }) {
	const [showRest, setShowRest] = d(false);
	const mine = contacts.value;
	const list = everyone.filter((u) => mine.has(u));
	const rest = everyone.filter((u) => !mine.has(u));
	return /* @__PURE__ */ a($, { children: [/* @__PURE__ */ a(Fold, {
		id: "contacts",
		title: "Contacts",
		count: list.length,
		unread: 0,
		open: !!find,
		extra: /* @__PURE__ */ a("button", {
			class: "side-invite",
			title: "Invite people to this RoomTalk",
			onClick: onInvite,
			children: "Invite"
		}),
		children: [canAsk() && !reader && /* @__PURE__ */ a(ClaudeRow, {}), list.length === 0 ? /* @__PURE__ */ a("p", {
			class: "side-empty",
			children: find ? "No contact by that name." : everyone.length ? "People you chat with show here. Add others from the list below." : "Nobody else yet. Use Invite to add people."
		}) : /* @__PURE__ */ a("ul", {
			class: "side-list",
			children: list.map((u) => /* @__PURE__ */ a(PersonRow, {
				u,
				reader,
				children: [CALL_URL && !reader && /* @__PURE__ */ a(PersonCall, { uid: u }), /* @__PURE__ */ a(PersonMenu, { u })]
			}, u))
		})]
	}), rest.length > 0 && /* @__PURE__ */ a("section", { children: [/* @__PURE__ */ a("h2", {
		class: "side-title",
		children: /* @__PURE__ */ a("button", {
			class: "link side-toggle",
			"aria-expanded": showRest,
			onClick: () => setShowRest(!showRest),
			children: [
				showRest ? "▾" : "▸",
				" Everyone else (",
				rest.length,
				")"
			]
		})
	}), (showRest || !!find) && /* @__PURE__ */ a("ul", {
		class: "side-list",
		children: rest.map((u) => /* @__PURE__ */ a(PersonRow, {
			u,
			reader,
			children: /* @__PURE__ */ a(PersonMenu, { u })
		}, u))
	})] })] });
}
/** Use any of your connectors that this page may call: pick one, fill in its form, run it. */
function ConnectorDialog() {
	const a$1 = actionOpen.value;
	const close = () => actionOpen.value = null;
	const [servers, setServers] = d(null);
	const [listErr, setListErr] = d("");
	const [server, setServer] = d("");
	const [tool, setTool] = d("");
	const [fields, setFields] = d(void 0);
	const [values, setValues] = d({});
	const [raw, setRaw] = d("{}");
	const [busy, setBusy] = d(false);
	const [sure, setSure] = d(false);
	const [out, setOut] = d(null);
	const [bad, setBad] = d("");
	A(() => {
		listConnectors().then((r) => r.ok ? setServers(r.servers) : setListErr(r.text));
	}, []);
	const info = servers?.find((s) => s.server === server);
	const t = info?.tools.find((x) => x.name === tool);
	const readOnly = t?.annotations ? !!t.annotations.readOnlyHint : /^(get|list|search|read|suggest|describe|find|query)_/.test(tool);
	const destructive = (t?.annotations?.destructiveHint ?? false) || /delete|trash|remove|spam|cancel|clear/.test(tool);
	const pick = (name) => {
		setTool(name);
		setFields(void 0);
		setOut(null);
		setSure(false);
		setBad("");
		if (!name) return;
		describe(server, name).then((f) => {
			setFields(f);
			setValues(f ? prefill(f, a$1.text) : {});
			setRaw(a$1.text ? JSON.stringify({ text: plain(a$1.text) }, null, 2) : "{}");
		});
	};
	const run = async () => {
		let input;
		if (fields) {
			const r = inputOf(fields, values);
			if ("bad" in r) return setBad(r.bad);
			input = r.input;
		} else try {
			input = JSON.parse(raw || "{}");
		} catch {
			return setBad("The input must be JSON, like {\"key\": \"value\"}.");
		}
		if (destructive && !sure) return setSure(true);
		setBad("");
		setBusy(true);
		setOut(null);
		const r = await runTool(server, tool, input, !readOnly);
		setBusy(false);
		setSure(false);
		setOut(r);
	};
	const setV = (k, v) => setValues({
		...values,
		[k]: v
	});
	const encrypted = encrypts(a$1.conv) && !!a$1.text;
	return /* @__PURE__ */ a(Dialog, {
		title: "Use a connector",
		onClose: close,
		children: [
			listErr && /* @__PURE__ */ a("p", {
				class: "error small",
				children: listErr
			}),
			!servers && !listErr && /* @__PURE__ */ a("p", {
				class: "muted",
				children: "Looking up your connectors…"
			}),
			servers && servers.length === 0 && /* @__PURE__ */ a("p", {
				class: "muted",
				children: "None of the connectors this page can use are connected to your Claude account. Add them in claude.ai Settings → Connectors."
			}),
			servers && servers.length > 0 && /* @__PURE__ */ a("div", {
				class: "row wrap",
				children: [/* @__PURE__ */ a("label", {
					class: "field",
					children: [/* @__PURE__ */ a("span", { children: "Connector" }), /* @__PURE__ */ a("select", {
						value: server,
						onChange: (e) => {
							setServer(e.target.value);
							setTool("");
							setFields(void 0);
							setOut(null);
						},
						children: [/* @__PURE__ */ a("option", {
							value: "",
							children: "Pick one…"
						}), servers.map((s) => /* @__PURE__ */ a("option", {
							value: s.server,
							children: [s.server, s.authStatus === "needs_reauth" ? " (sign in again)" : ""]
						}, s.server))]
					})]
				}), info && /* @__PURE__ */ a("label", {
					class: "field",
					children: [/* @__PURE__ */ a("span", { children: "Action" }), /* @__PURE__ */ a("select", {
						value: tool,
						onChange: (e) => pick(e.target.value),
						children: [/* @__PURE__ */ a("option", {
							value: "",
							children: "Pick one…"
						}), info.tools.map((x) => /* @__PURE__ */ a("option", {
							value: x.name,
							children: x.name.replace(/_/g, " ")
						}, x.name))]
					})]
				})]
			}),
			info?.authStatus === "needs_reauth" && /* @__PURE__ */ a("p", {
				class: "error small",
				children: [server, " needs you to sign in again. Reconnect it in claude.ai Settings → Connectors."]
			}),
			t?.description && /* @__PURE__ */ a("p", {
				class: "muted small",
				children: t.description.slice(0, 400)
			}),
			tool && fields === void 0 && /* @__PURE__ */ a("p", {
				class: "muted small",
				children: "Reading what this action needs…"
			}),
			tool && fields === null && /* @__PURE__ */ a("label", {
				class: "field",
				children: [/* @__PURE__ */ a("span", { children: "Input (JSON; this action didn't say what it takes)" }), /* @__PURE__ */ a("textarea", {
					rows: 6,
					value: raw,
					onInput: (e) => setRaw(e.target.value)
				})]
			}),
			tool && fields && fields.map((f) => f.type === "bool" ? /* @__PURE__ */ a("label", {
				class: "check",
				title: f.help,
				children: [/* @__PURE__ */ a("input", {
					type: "checkbox",
					checked: values[f.name] === true,
					onChange: (e) => setV(f.name, e.target.checked)
				}), f.label]
			}, f.name) : /* @__PURE__ */ a("label", {
				class: "field",
				children: [
					/* @__PURE__ */ a("span", { children: [
						f.label,
						f.required ? " *" : "",
						f.type === "list" ? " (separate with commas)" : f.type === "json" ? " (JSON)" : ""
					] }),
					f.type === "choice" ? /* @__PURE__ */ a("select", {
						value: String(values[f.name] ?? ""),
						onChange: (e) => setV(f.name, e.target.value),
						children: [/* @__PURE__ */ a("option", {
							value: "",
							children: f.required ? "Pick one…" : "(none)"
						}), f.choices.map((c) => /* @__PURE__ */ a("option", {
							value: c,
							children: c
						}, c))]
					}) : f.type === "long" || f.type === "json" ? /* @__PURE__ */ a("textarea", {
						rows: f.type === "long" ? 5 : 3,
						value: String(values[f.name] ?? ""),
						onInput: (e) => setV(f.name, e.target.value)
					}) : /* @__PURE__ */ a("input", {
						type: "text",
						inputMode: f.type === "number" ? "decimal" : void 0,
						value: String(values[f.name] ?? ""),
						onInput: (e) => setV(f.name, e.target.value)
					}),
					f.help && /* @__PURE__ */ a("small", {
						class: "muted",
						children: f.help
					})
				]
			}, f.name)),
			encrypted && tool && /* @__PURE__ */ a("p", {
				class: "muted small",
				children: [
					"🔓 Text from this chat leaves its encryption: it goes to ",
					server,
					" through your connector."
				]
			}),
			tool && fields !== void 0 && /* @__PURE__ */ a("p", {
				class: "muted small",
				children: readOnly ? `Reads from your ${server}; changes nothing.` : `This can change things in your ${server}. It runs as you, once, when you press the button.`
			}),
			bad && /* @__PURE__ */ a("p", {
				class: "error small",
				children: bad
			}),
			sure && /* @__PURE__ */ a("p", {
				class: "error small",
				children: [
					"This can delete or overwrite something in your ",
					server,
					". Press again to go ahead."
				]
			}),
			out && !out.ok && /* @__PURE__ */ a("p", {
				class: "error small",
				children: out.text
			}),
			out && out.ok && /* @__PURE__ */ a($, { children: [out.links.map((l) => /* @__PURE__ */ a("p", {
				class: "small",
				children: /* @__PURE__ */ a("a", {
					href: l,
					target: "_blank",
					rel: "noopener noreferrer",
					children: l.length > 70 ? l.slice(0, 70) + "…" : l
				})
			}, l)), /* @__PURE__ */ a("pre", {
				class: "tool-out",
				children: out.text
			})] }),
			/* @__PURE__ */ a("div", {
				class: "dialog-actions",
				children: [/* @__PURE__ */ a("button", {
					onClick: close,
					children: "Close"
				}), tool && fields !== void 0 && /* @__PURE__ */ a("button", {
					class: "primary",
					disabled: busy || info?.authStatus === "needs_reauth",
					onClick: () => void run(),
					children: busy ? "Working…" : sure ? "Yes, do it" : readOnly ? "Run" : "Run it"
				})]
			})
		]
	});
}
/** Add an event to your calendar, or send an email, through your own connectors. */
function ActionDialog() {
	const a$2 = actionOpen.value;
	const close = () => actionOpen.value = null;
	const conv = convs.value[a$2.conv];
	const where = conv ? conv.kind === "group" ? `# ${conv.name}` : convTitle(conv) : "RoomTalk";
	const body0 = a$2.text ? `${plain(a$2.text)}\n\n(from ${where} in RoomTalk)` : "";
	const tomorrow = new Date(Date.now() + 864e5);
	const p2 = (n) => String(n).padStart(2, "0");
	const [summary, setSummary] = d(a$2.title);
	const [date, setDate] = d(`${tomorrow.getFullYear()}-${p2(tomorrow.getMonth() + 1)}-${p2(tomorrow.getDate())}`);
	const [start, setStart] = d("10:00");
	const [minutes, setMinutes] = d(30);
	const [allDay, setAllDay] = d(false);
	const [location, setLocation] = d("");
	const [guests, setGuests] = d("");
	const [meet, setMeet] = d(false);
	const [to, setTo] = d("");
	const [cc, setCc] = d("");
	const [body, setBody] = d(body0);
	const [busy, setBusy] = d(false);
	const [out, setOut] = d(null);
	const [sentAs, setSentAs] = d("event");
	const val = (f) => (e) => f(e.target.value);
	const encrypted = !!conv && encrypts(a$2.conv) && !!a$2.text;
	const g = addresses(guests);
	const t = addresses(to);
	const c = addresses(cc);
	const event = a$2.kind === "event";
	const run = async (kind, f) => {
		setBusy(true);
		setOut(null);
		setSentAs(kind);
		const r = await f();
		setBusy(false);
		setOut(r);
	};
	const bad = event ? g.bad : [...t.bad, ...c.bad];
	const ready = event ? !!summary.trim() && !!date && (allDay || !!start) && !g.bad.length : t.ok.length > 0 && !bad.length;
	if (out && out.ok) return /* @__PURE__ */ a(Dialog, {
		title: event ? `Add to ${CALENDAR}` : `Email from ${MAIL}`,
		onClose: close,
		children: [
			/* @__PURE__ */ a("p", { children: sentAs === "event" ? "Added to your calendar." : sentAs === "draft" ? "Saved in your Gmail drafts." : "Sent." }),
			out.url && /* @__PURE__ */ a("p", { children: /* @__PURE__ */ a("a", {
				href: out.url,
				target: "_blank",
				rel: "noopener noreferrer",
				children: ["Open it in ", event ? "Google Calendar" : "Gmail"]
			}) }),
			/* @__PURE__ */ a("div", {
				class: "dialog-actions",
				children: /* @__PURE__ */ a("button", {
					class: "primary",
					onClick: close,
					children: "Close"
				})
			})
		]
	});
	return /* @__PURE__ */ a(Dialog, {
		title: event ? `Add to ${CALENDAR}` : `Email from ${MAIL}`,
		onClose: close,
		children: [
			event ? /* @__PURE__ */ a($, { children: [
				/* @__PURE__ */ a("label", {
					class: "field",
					children: [/* @__PURE__ */ a("span", { children: "Title" }), /* @__PURE__ */ a("input", {
						type: "text",
						maxLength: 300,
						value: summary,
						onInput: val(setSummary),
						autoFocus: true
					})]
				}),
				/* @__PURE__ */ a("div", {
					class: "row wrap",
					children: [/* @__PURE__ */ a("label", {
						class: "field",
						children: [/* @__PURE__ */ a("span", { children: "Date" }), /* @__PURE__ */ a("input", {
							type: "date",
							value: date,
							onInput: val(setDate)
						})]
					}), !allDay && /* @__PURE__ */ a($, { children: [/* @__PURE__ */ a("label", {
						class: "field",
						children: [/* @__PURE__ */ a("span", { children: "Start" }), /* @__PURE__ */ a("input", {
							type: "time",
							value: start,
							onInput: val(setStart)
						})]
					}), /* @__PURE__ */ a("label", {
						class: "field",
						children: [/* @__PURE__ */ a("span", { children: "Length" }), /* @__PURE__ */ a("select", {
							value: String(minutes),
							onChange: (e) => setMinutes(Number(e.target.value)),
							children: [
								15,
								30,
								45,
								60,
								90,
								120,
								180,
								240
							].map((m) => /* @__PURE__ */ a("option", {
								value: String(m),
								children: m < 60 ? `${m} min` : `${m / 60} h`
							}, m))
						})]
					})] })]
				}),
				/* @__PURE__ */ a("label", {
					class: "check",
					children: [/* @__PURE__ */ a("input", {
						type: "checkbox",
						checked: allDay,
						onChange: (e) => setAllDay(e.target.checked)
					}), "All day"]
				}),
				/* @__PURE__ */ a("label", {
					class: "field",
					children: [/* @__PURE__ */ a("span", { children: "Where (optional)" }), /* @__PURE__ */ a("input", {
						type: "text",
						maxLength: 300,
						value: location,
						onInput: val(setLocation)
					})]
				}),
				/* @__PURE__ */ a("label", {
					class: "field",
					children: [/* @__PURE__ */ a("span", { children: "Invite by email (optional, separate with commas)" }), /* @__PURE__ */ a("input", {
						type: "text",
						value: guests,
						onInput: val(setGuests),
						placeholder: "name@example.com"
					})]
				}),
				/* @__PURE__ */ a("label", {
					class: "check",
					children: [/* @__PURE__ */ a("input", {
						type: "checkbox",
						checked: meet,
						onChange: (e) => setMeet(e.target.checked)
					}), "Add a Google Meet link"]
				}),
				/* @__PURE__ */ a("label", {
					class: "field",
					children: [/* @__PURE__ */ a("span", { children: "Notes" }), /* @__PURE__ */ a("textarea", {
						rows: 4,
						value: body,
						onInput: val(setBody)
					})]
				})
			] }) : /* @__PURE__ */ a($, { children: [
				/* @__PURE__ */ a("label", {
					class: "field",
					children: [/* @__PURE__ */ a("span", { children: "To (separate with commas)" }), /* @__PURE__ */ a("input", {
						type: "text",
						value: to,
						onInput: val(setTo),
						placeholder: "name@example.com",
						autoFocus: true
					})]
				}),
				/* @__PURE__ */ a("label", {
					class: "field",
					children: [/* @__PURE__ */ a("span", { children: "Cc (optional)" }), /* @__PURE__ */ a("input", {
						type: "text",
						value: cc,
						onInput: val(setCc)
					})]
				}),
				/* @__PURE__ */ a("label", {
					class: "field",
					children: [/* @__PURE__ */ a("span", { children: "Subject" }), /* @__PURE__ */ a("input", {
						type: "text",
						maxLength: 300,
						value: summary,
						onInput: val(setSummary)
					})]
				}),
				/* @__PURE__ */ a("label", {
					class: "field",
					children: [/* @__PURE__ */ a("span", { children: "Message" }), /* @__PURE__ */ a("textarea", {
						rows: 7,
						value: body,
						onInput: val(setBody)
					})]
				})
			] }),
			bad.length > 0 && /* @__PURE__ */ a("p", {
				class: "error small",
				children: ["Not an email address: ", bad.slice(0, 3).join(", ")]
			}),
			encrypted && /* @__PURE__ */ a("p", {
				class: "muted small",
				children: "🔓 This text leaves this chat's encryption: it goes to Google through your connector."
			}),
			/* @__PURE__ */ a("p", {
				class: "muted small",
				children: event ? g.ok.length ? `Creates the event in your own calendar and invites ${g.ok.length} ${g.ok.length === 1 ? "person" : "people"}; Google emails them.` : "Creates the event in your own calendar. Nobody else is told." : `Sends from your own Gmail${t.ok.length ? ` to ${t.ok.join(", ")}` : ""}. Messenger doesn't keep the addresses.`
			}),
			out && !out.ok && /* @__PURE__ */ a("p", {
				class: "error small",
				children: out.text
			}),
			/* @__PURE__ */ a("div", {
				class: "dialog-actions",
				children: [/* @__PURE__ */ a("button", {
					onClick: close,
					children: "Cancel"
				}), event ? /* @__PURE__ */ a("button", {
					class: "primary",
					disabled: !ready || busy,
					onClick: () => void run("event", () => addEvent({
						summary,
						date,
						start,
						minutes,
						allDay,
						description: body,
						location,
						guests: g.ok,
						meet
					})),
					children: busy ? "Adding…" : "Add to calendar"
				}) : /* @__PURE__ */ a($, { children: [/* @__PURE__ */ a("button", {
					disabled: !ready || busy,
					onClick: () => void run("draft", () => sendMail({
						to: t.ok,
						cc: c.ok,
						subject: summary,
						body
					}, true)),
					children: "Save as draft"
				}), /* @__PURE__ */ a("button", {
					class: "primary",
					disabled: !ready || busy,
					onClick: () => void run("sent", () => sendMail({
						to: t.ok,
						cc: c.ok,
						subject: summary,
						body
					}, false)),
					children: busy ? "Sending…" : "Send"
				})] })]
			})
		]
	});
}
/** Share one claude.ai link into one or more chats: from "Share a Claude link", or a paste or drop anywhere. */
function ShareLink({ start, onClose }) {
	const [url, setUrl] = d(start);
	const [kind, setKind] = d(null);
	const [title, setTitle] = d("");
	const [note, setNote] = d("");
	const [pick, setPick] = d(new Set(current.value && convs.value[current.value] ? [current.value] : []));
	const [done, setDone] = d("");
	const clean = findLinks(url)[0] ?? "";
	const found = clean ? classifyLink(clean) : null;
	const k = kind ?? (found?.kind || "other");
	const chats = myConvs.value;
	const send = () => {
		if (!found || pick.size === 0) return;
		const card = {
			url: clean,
			kind: k,
			title: title.trim().slice(0, 120),
			desc: ""
		};
		const text = note.trim() ? `${note.trim()}\n${clean}` : clean;
		for (const c of pick) post(c, text, void 0, card);
		setDone(`Shared to ${pick.size} chat${pick.size === 1 ? "" : "s"}.`);
		setTimeout(onClose, 900);
	};
	return /* @__PURE__ */ a(Dialog, {
		title: "Share a Claude link",
		onClose,
		children: /* @__PURE__ */ a("form", {
			class: "share-link",
			onSubmit: (e) => {
				e.preventDefault();
				send();
			},
			children: [
				/* @__PURE__ */ a("label", {
					class: "field",
					children: ["Link", /* @__PURE__ */ a("input", {
						type: "url",
						autoFocus: !start,
						placeholder: "Paste a claude.ai link (Copy link in Claude's Share dialog)",
						value: url,
						onInput: (e) => setUrl(e.target.value)
					})]
				}),
				clean && !found && /* @__PURE__ */ a("p", {
					class: "small warn-text",
					children: "That isn't a claude.ai link."
				}),
				found && /* @__PURE__ */ a($, { children: [
					/* @__PURE__ */ a("div", {
						class: "row",
						children: [/* @__PURE__ */ a("span", { children: cardIcon(k) }), found.kind === "artifact" ? /* @__PURE__ */ a("select", {
							"aria-label": "Kind",
							value: k,
							onChange: (e) => setKind(e.target.value),
							children: [/* @__PURE__ */ a("option", {
								value: "artifact",
								children: "Artifact"
							}), /* @__PURE__ */ a("option", {
								value: "doc",
								children: "Claude Doc"
							})]
						}) : /* @__PURE__ */ a("span", {
							class: "muted small",
							children: CARD_KINDS[k]
						})]
					}),
					/* @__PURE__ */ a("label", {
						class: "field",
						children: ["Title", /* @__PURE__ */ a("input", {
							type: "text",
							maxLength: 120,
							autoFocus: !!start,
							placeholder: "What is it?",
							value: title,
							onInput: (e) => setTitle(e.target.value)
						})]
					}),
					/* @__PURE__ */ a("label", {
						class: "field",
						children: ["Note (optional)", /* @__PURE__ */ a("input", {
							type: "text",
							maxLength: 500,
							value: note,
							onInput: (e) => setNote(e.target.value)
						})]
					}),
					/* @__PURE__ */ a("fieldset", {
						class: "pick",
						children: [/* @__PURE__ */ a("legend", { children: "Share to" }), chats.length === 0 ? /* @__PURE__ */ a("p", {
							class: "muted small",
							children: "No chats yet."
						}) : /* @__PURE__ */ a("ul", {
							class: "pick-list",
							children: chats.map((c) => /* @__PURE__ */ a("li", { children: /* @__PURE__ */ a("label", {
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
						})]
					}),
					k !== "chat" && /* @__PURE__ */ a("p", {
						class: "muted small",
						children: "This link opens only for people who have access in Claude. If someone here doesn't, add them in Claude's Share dialog (invite by email)."
					})
				] }),
				/* @__PURE__ */ a("div", {
					class: "row",
					children: [
						/* @__PURE__ */ a("button", {
							type: "submit",
							class: "primary",
							disabled: !found || pick.size === 0 || !!done,
							children: "Share"
						}),
						/* @__PURE__ */ a("button", {
							type: "button",
							onClick: onClose,
							children: "Cancel"
						}),
						done && /* @__PURE__ */ a("span", {
							class: "small",
							children: done
						})
					]
				}),
				/* @__PURE__ */ a("p", {
					class: "muted small",
					children: "Tip: copy a link in Claude, then press Ctrl+V anywhere in Messenger (outside a text box), or drag a link onto it."
				})
			]
		})
	});
}
function NotifySettings({ onClose }) {
	const [inst, setInst] = d("");
	A(() => {
		installState().then(setInst, () => {});
	}, []);
	const q = notifyPrefs.value.quiet;
	const ns = notifyState.value;
	return /* @__PURE__ */ a(Dialog, {
		title: "Notifications",
		onClose,
		children: /* @__PURE__ */ a("div", {
			class: "notify-settings",
			children: [
				/* @__PURE__ */ a("section", { children: [
					/* @__PURE__ */ a("h3", { children: "On this device" }),
					/* @__PURE__ */ a("p", {
						class: "muted small",
						children: [
							ns === "granted" && "System notifications are on. While this window is open you get a short note in the corner instead.",
							ns === "ask" && "System notifications are off. While the page is open you still get a short note in the corner.",
							ns === "denied" && "System notifications were turned down. Allow them in the app's permissions to get them back.",
							ns === "unavailable" && "System notifications need the Claude desktop app with RoomTalk installed. While the page is open you get a short note in the corner."
						]
					}),
					/* @__PURE__ */ a("div", {
						class: "row",
						children: [ns === "ask" && /* @__PURE__ */ a("button", {
							onClick: () => void enableNotifications(),
							children: "Turn on system notifications"
						}), inst === "available" && /* @__PURE__ */ a("button", {
							onClick: () => void install().then(setInst),
							children: "Install as a desktop app"
						})]
					})
				] }),
				/* @__PURE__ */ a("section", { children: [
					/* @__PURE__ */ a("h3", { children: "Quiet hours" }),
					/* @__PURE__ */ a("label", {
						class: "check",
						children: [/* @__PURE__ */ a("input", {
							type: "checkbox",
							checked: q.on,
							onChange: (e) => setQuiet({
								...q,
								on: e.target.checked
							})
						}), "Don't notify between"]
					}),
					/* @__PURE__ */ a("div", {
						class: "row",
						children: [
							/* @__PURE__ */ a("input", {
								type: "time",
								"aria-label": "Quiet from",
								value: q.from,
								disabled: !q.on,
								onChange: (e) => setQuiet({
									...q,
									from: e.target.value
								})
							}),
							/* @__PURE__ */ a("span", { children: "and" }),
							/* @__PURE__ */ a("input", {
								type: "time",
								"aria-label": "Quiet until",
								value: q.to,
								disabled: !q.on,
								onChange: (e) => setQuiet({
									...q,
									to: e.target.value
								})
							})
						]
					}),
					/* @__PURE__ */ a("label", {
						class: "check",
						children: [/* @__PURE__ */ a("input", {
							type: "checkbox",
							checked: q.mentions,
							disabled: !q.on,
							onChange: (e) => setQuiet({
								...q,
								mentions: e.target.checked
							})
						}), "Still notify when someone @mentions me"]
					}),
					/* @__PURE__ */ a("p", {
						class: "muted small",
						children: "Times are this device's local time."
					})
				] }),
				/* @__PURE__ */ a(RingtoneSettings, {}),
				inAppPossible() && /* @__PURE__ */ a("section", { children: [
					/* @__PURE__ */ a("h3", { children: "Calls" }),
					/* @__PURE__ */ a("label", {
						class: "check",
						children: [/* @__PURE__ */ a("input", {
							type: "checkbox",
							checked: !inAppOff.value,
							onChange: (e) => setInAppOff(!e.target.checked)
						}), "Run calls in this app window"]
					}),
					/* @__PURE__ */ a("p", {
						class: "muted small",
						children: "Turn this off to open calls in your browser instead."
					})
				] }),
				/* @__PURE__ */ a("section", { children: [
					/* @__PURE__ */ a("h3", { children: "Each chat" }),
					/* @__PURE__ */ a("p", {
						class: "muted small",
						children: "New chats: direct messages notify for every message, groups only for mentions. Muted chats never notify and leave the badge count."
					}),
					myConvs.value.length === 0 ? /* @__PURE__ */ a("p", {
						class: "muted small",
						children: "No chats yet."
					}) : /* @__PURE__ */ a("ul", {
						class: "notify-list",
						children: myConvs.value.map((c) => /* @__PURE__ */ a("li", { children: [/* @__PURE__ */ a("span", {
							class: "grow",
							children: c.kind === "group" ? `# ${c.name}` : convTitle(c)
						}), /* @__PURE__ */ a(BellSelect, { conv: c })] }, c.id))
					})
				] }),
				/* @__PURE__ */ a("p", {
					class: "muted small",
					children: "These settings are kept on this device only."
				})
			]
		})
	});
}
/** The incoming-call sound on this device. */
function RingtoneSettings() {
	const [err, setErr] = d("");
	const choice = ringChoice.value;
	const pick = (v) => () => setRingChoice(v);
	return /* @__PURE__ */ a($, { children: [/* @__PURE__ */ a("section", { children: [
		/* @__PURE__ */ a("h3", { children: "New message sound" }),
		/* @__PURE__ */ a("label", {
			class: "check",
			children: [/* @__PURE__ */ a("input", {
				type: "checkbox",
				checked: msgSound.value,
				onChange: (e) => setMsgSound(e.target.checked)
			}), "Play a short chime for new messages"]
		}),
		/* @__PURE__ */ a("div", {
			class: "row",
			children: /* @__PURE__ */ a("button", {
				onClick: () => playChime(true),
				children: "Play it"
			})
		}),
		/* @__PURE__ */ a("p", {
			class: "muted small",
			children: "It follows each chat's setting (All, Mentions, Mute) and quiet hours, and stays quiet while you're Busy or on a call, or reading that chat."
		})
	] }), /* @__PURE__ */ a("section", { children: [
		/* @__PURE__ */ a("h3", { children: "Incoming call sound" }),
		/* @__PURE__ */ a("label", {
			class: "check",
			children: [/* @__PURE__ */ a("input", {
				type: "radio",
				name: "ring",
				checked: choice === "builtin",
				onChange: pick("builtin")
			}), "Built-in ringtone"]
		}),
		/* @__PURE__ */ a("label", {
			class: "check",
			children: [
				/* @__PURE__ */ a("input", {
					type: "radio",
					name: "ring",
					checked: choice === "custom",
					disabled: !customName.value,
					onChange: pick("custom")
				}),
				"My own sound",
				customName.value ? `: ${customName.value}` : " (pick a file below)"
			]
		}),
		/* @__PURE__ */ a("label", {
			class: "check",
			children: [/* @__PURE__ */ a("input", {
				type: "radio",
				name: "ring",
				checked: choice === "off",
				onChange: pick("off")
			}), "No sound"]
		}),
		/* @__PURE__ */ a("div", {
			class: "row",
			children: [
				/* @__PURE__ */ a("label", {
					class: "file",
					children: ["Pick a sound file…", /* @__PURE__ */ a("input", {
						type: "file",
						accept: "audio/*",
						onChange: async (e) => {
							const el = e.target;
							const f = el.files?.[0];
							el.value = "";
							if (f) setErr(await setCustomRingtone(f));
						}
					})]
				}),
				customName.value && /* @__PURE__ */ a("button", {
					onClick: () => void clearCustomRingtone(),
					children: "Remove my sound"
				}),
				choice !== "off" && /* @__PURE__ */ a("button", {
					onClick: previewRingtone,
					children: "Play it"
				})
			]
		}),
		err && /* @__PURE__ */ a("p", {
			class: "error small",
			children: err
		}),
		/* @__PURE__ */ a("p", {
			class: "muted small",
			children: "Your sound file stays in this browser. Muted chats and quiet hours don't ring; the call still shows on the page."
		})
	] })] });
}
function roleLabel(r) {
	return ROLES.find((x) => x.id === r)?.label ?? r;
}
/**
* The three-dot menu beside a person: rename, level, and add to or delete from
* your contacts. What you may do depends on your level; the rest is left out.
*/
function PersonMenu({ u }) {
	const [at, setAt] = d(null);
	const [renaming, setRenaming] = d(false);
	const [draft, setDraft] = d("");
	const btn = T(null);
	const box = T(null);
	const self = u === me.value.uid;
	const admin = myRole.value === "admin";
	const close = () => (setAt(null), setRenaming(false));
	A(() => {
		if (!at) return;
		const away = (e) => {
			const t = e.target;
			if (!box.current?.contains(t) && !btn.current?.contains(t)) close();
		};
		const key = (e) => e.key === "Escape" && (close(), btn.current?.focus());
		document.addEventListener("pointerdown", away, true);
		document.addEventListener("keydown", key);
		window.addEventListener("resize", close);
		return () => {
			document.removeEventListener("pointerdown", away, true);
			document.removeEventListener("keydown", key);
			window.removeEventListener("resize", close);
		};
	}, [at]);
	const open = () => {
		if (at) return close();
		const r = btn.current.getBoundingClientRect();
		setAt({
			top: Math.min(r.bottom + 4, window.innerHeight - 250),
			left: Math.max(8, Math.min(r.left, window.innerWidth - 240))
		});
	};
	const name = nameOf(u);
	const pendingRole = outbox.value.find((r) => r.type === "role" && r.uid === u);
	const role = pendingRole?.role ?? roleOf(u);
	const canRename = admin || self;
	const canLevel = admin && !self && !isOwnerUid(u);
	const mine = contacts.value.has(u);
	return /* @__PURE__ */ a($, { children: [/* @__PURE__ */ a("button", {
		ref: btn,
		class: "side-more",
		title: self ? "Your name" : `More for ${name}`,
		"aria-label": self ? "Your name" : `More for ${name}`,
		"aria-haspopup": "menu",
		"aria-expanded": !!at,
		onClick: open,
		children: "⋮"
	}), at && /* @__PURE__ */ a("div", {
		ref: box,
		class: "menu",
		role: "menu",
		style: {
			top: `${at.top}px`,
			left: `${at.left}px`
		},
		children: renaming ? /* @__PURE__ */ a("form", {
			class: "menu-form",
			onSubmit: (e) => {
				e.preventDefault();
				setNick(u, draft);
				close();
			},
			children: [
				/* @__PURE__ */ a("label", {
					class: "small muted",
					for: `nick-${u}`,
					children: self ? "Your name in Messenger" : `Name for ${givenName(u) || name}`
				}),
				/* @__PURE__ */ a("input", {
					id: `nick-${u}`,
					value: draft,
					maxLength: 40,
					placeholder: givenName(u) || "Name",
					onInput: (e) => setDraft(e.target.value),
					ref: (el) => void (el && document.activeElement !== el && el.focus())
				}),
				/* @__PURE__ */ a("p", {
					class: "small muted",
					children: "Everyone sees this name. Save it empty to go back to the Claude name."
				}),
				/* @__PURE__ */ a("div", {
					class: "menu-row",
					children: [/* @__PURE__ */ a("button", {
						class: "small primary",
						type: "submit",
						children: "Save"
					}), /* @__PURE__ */ a("button", {
						class: "small",
						type: "button",
						onClick: close,
						children: "Cancel"
					})]
				})
			]
		}) : /* @__PURE__ */ a($, { children: [canRename && /* @__PURE__ */ a("button", {
			role: "menuitem",
			onClick: () => {
				setDraft(people.value[u]?.nick ?? "");
				setRenaming(true);
			},
			children: "Rename…"
		}), !self && /* @__PURE__ */ a($, { children: [
			/* @__PURE__ */ a("div", {
				class: "menu-head",
				children: ["Level", pendingRole ? " (saving…)" : ""]
			}),
			canLevel ? ROLES.map((x) => /* @__PURE__ */ a("button", {
				role: "menuitemradio",
				"aria-checked": x.id === role,
				title: x.can,
				onClick: () => (x.id !== role && setRole(u, x.id), close()),
				children: [/* @__PURE__ */ a("span", {
					class: "menu-check",
					"aria-hidden": "true",
					children: x.id === role ? "✓" : ""
				}), x.label]
			}, x.id)) : /* @__PURE__ */ a("div", {
				class: "menu-note",
				title: ROLES.find((x) => x.id === role)?.can,
				children: [
					roleLabel(role),
					isOwnerUid(u) ? " (owner)" : "",
					admin ? "" : " · only an Admin can change it"
				]
			}),
			/* @__PURE__ */ a("div", { class: "menu-sep" }),
			mine ? /* @__PURE__ */ a("button", {
				role: "menuitem",
				class: "danger",
				title: "Takes them off your Contacts list. Your chats with them stay.",
				onClick: () => (removeContact(u), close()),
				children: "Delete contact"
			}) : /* @__PURE__ */ a("button", {
				role: "menuitem",
				onClick: () => (addContact(u), close()),
				children: "Add to contacts"
			})
		] })] })
	})] });
}
function SearchView() {
	const [all, setAll] = d("idle");
	const q = parseQuery(searchQ.value);
	const uid = me.value.uid;
	const results = [];
	if (!isEmpty(q)) for (const conv of myConvs.value) {
		if (!conv.members.includes(uid)) continue;
		const chat = conv.kind === "group" ? conv.name : convTitle(conv);
		for (const m of messagesOf(conv.id)) {
			if (m.pending) continue;
			const plain = plainText(m.text);
			if (matches(q, m, plain, chat, nameOf(m.by))) results.push({
				conv,
				m,
				plain
			});
		}
	}
	results.sort((a, b) => b.m.t - a.m.t);
	const shown = results.slice(0, 200);
	return /* @__PURE__ */ a("main", {
		class: "main",
		"aria-label": "Search results",
		children: [/* @__PURE__ */ a("header", {
			class: "conv-head",
			children: [
				/* @__PURE__ */ a("button", {
					class: "icon back",
					onClick: () => searchQ.value = "",
					"aria-label": "Close search",
					children: "‹"
				}),
				/* @__PURE__ */ a("div", {
					class: "grow",
					children: [/* @__PURE__ */ a("h1", { children: "Search" }), /* @__PURE__ */ a("p", {
						class: "muted small",
						children: isEmpty(q) ? "Type a word, or use in:, from:, has:file, has:link, has:claude-link" : `${results.length} result${results.length === 1 ? "" : "s"}${results.length > shown.length ? `, newest ${shown.length} shown` : ""}`
					})]
				}),
				/* @__PURE__ */ a("button", {
					disabled: all !== "idle",
					onClick: () => {
						setAll("loading");
						loadAllHistory().then(() => setAll("done"), () => setAll("idle"));
					},
					children: all === "loading" ? "Loading…" : all === "done" ? "All history loaded" : "Search all history"
				})
			]
		}), /* @__PURE__ */ a("div", {
			class: "msgs",
			children: [!isEmpty(q) && results.length === 0 && /* @__PURE__ */ a("p", {
				class: "muted center-text",
				children: ["No messages found", all === "done" ? "." : " in recent history. Try Search all history."]
			}), /* @__PURE__ */ a("ul", {
				class: "results",
				children: shown.map(({ conv, m, plain }) => /* @__PURE__ */ a("li", { children: /* @__PURE__ */ a("button", {
					class: "result",
					onClick: () => {
						focusMsg.value = m.id;
						searchQ.value = "";
						openConv(conv.id);
					},
					children: [/* @__PURE__ */ a("span", {
						class: "result-meta",
						children: [/* @__PURE__ */ a("strong", { children: conv.kind === "group" ? `# ${conv.name}` : convTitle(conv) }), /* @__PURE__ */ a("span", {
							class: "muted small",
							children: [
								nameOf(m.by),
								" · ",
								dayLabel(m.t),
								" ",
								timeFmt.format(m.t),
								m.thr ? " · in a thread" : ""
							]
						})]
					}), /* @__PURE__ */ a("span", {
						class: "result-text",
						children: snippet(plain || m.file?.name || m.card?.title || "", q.terms)
					})]
				}) }, m.id))
			})]
		})]
	});
}
/** About 160 characters around the first match, with matches marked. */
function snippet(text, terms) {
	const flat = text.replace(/\s+/g, " ");
	const low = fold(flat);
	const first = terms.length ? Math.max(0, Math.min(...terms.map((t) => low.indexOf(t)).filter((i) => i >= 0), flat.length)) : 0;
	const start = Math.max(0, first - 50);
	const part = flat.slice(start, start + 160);
	const lowPart = fold(part);
	const out = [];
	let i = 0;
	while (i < part.length) {
		let hit = -1;
		let len = 0;
		for (const t of terms) {
			const at = lowPart.indexOf(t, i);
			if (t && at >= 0 && (hit < 0 || at < hit)) {
				hit = at;
				len = t.length;
			}
		}
		if (hit < 0) {
			out.push(part.slice(i));
			break;
		}
		if (hit > i) out.push(part.slice(i, hit));
		out.push(/* @__PURE__ */ a("mark", { children: part.slice(hit, hit + len) }, hit));
		i = hit + len;
	}
	return /* @__PURE__ */ a($, { children: [
		start > 0 && "…",
		out,
		start + 160 < flat.length && "…"
	] });
}
/** Call in a chat: joins the call already running there, or starts one. */
function CallButton({ conv }) {
	const { secret, live: a$3 } = callTarget(conv);
	const c = convs.value[conv];
	const other = c?.kind === "dm" ? c.members.find((u) => u !== me.value?.uid) : void 0;
	const off = !a$3 && !!other && statusOf(other) === "offline";
	return /* @__PURE__ */ a("a", {
		class: `btn ${a$3 ? "call-live" : ""}`,
		href: joinLink(secret, convs.value[conv]?.kind === "dm", !a$3, !!c?.claude),
		target: "_blank",
		rel: "opener",
		title: a$3 ? `Join the call ${nameOf(a$3.by)} started at ${new Date(a$3.at).toLocaleTimeString([], {
			hour: "numeric",
			minute: "2-digit"
		})}` : "Start a voice or video call in this chat",
		onClick: (e) => (popCall(e, secret), callClicked(conv, secret)),
		children: [
			/* @__PURE__ */ a(Phone, { tone: off ? "off" : "ok" }),
			" ",
			a$3 ? "Join call" : "Call"
		]
	});
}
/** The small Call link beside a person's name. */
function PersonCall({ uid }) {
	if (!uid) return null;
	const { secret, live } = callTarget(dmIdWith(uid));
	const label = live ? `Join the call with ${nameOf(uid)}` : `Call ${nameOf(uid)}`;
	const off = !live && statusOf(uid) === "offline";
	return /* @__PURE__ */ a("a", {
		class: `side-call ${live ? "call-live" : ""}`,
		href: joinLink(secret, true, !live),
		target: "_blank",
		rel: "opener",
		title: label,
		"aria-label": label,
		onClick: (e) => (popCall(e, secret), personCallClicked(uid, secret)),
		children: /* @__PURE__ */ a(Phone, { tone: off ? "off" : "ok" })
	});
}
/** An incoming call: who is calling, with Join. */
function Ring() {
	const r = ringing.value;
	if (!r) return null;
	const c = convs.value[r.conv];
	const where = c && c.kind === "group" ? ` in ${convTitle(c)}` : "";
	return /* @__PURE__ */ a("div", {
		class: "ring",
		role: "alertdialog",
		"aria-label": "Incoming call",
		children: [
			/* @__PURE__ */ a("span", {
				class: "ring-icon",
				"aria-hidden": "true",
				children: /* @__PURE__ */ a(Phone, {})
			}),
			/* @__PURE__ */ a("div", {
				class: "ring-text",
				children: [/* @__PURE__ */ a("span", { children: [
					/* @__PURE__ */ a("strong", { children: nameOf(r.by) }),
					" is calling",
					where
				] }), /* @__PURE__ */ a("span", {
					class: "small",
					children: [soundBlocked.value ? "Click anywhere on this page to hear the ringtone. " : "", inAppCalls() ? "The call opens right here." : "The call opens in its own window, or in your browser."]
				})]
			}),
			/* @__PURE__ */ a("div", {
				class: "ring-actions",
				children: [/* @__PURE__ */ a("a", {
					class: "btn primary",
					href: joinLink(r.secret, c?.kind === "dm", false, !!c?.claude),
					target: "_blank",
					rel: "opener",
					onClick: (e) => (popCall(e, r.secret), answerRing()),
					children: "Join"
				}), /* @__PURE__ */ a("button", {
					onClick: stopRinging,
					children: "Dismiss"
				})]
			})
		]
	});
}
/** A short in-page note about a new message in another chat. */
function Toast() {
	const t = toast.value;
	A(() => {
		if (!t) return;
		const h = setTimeout(() => toast.value?.at === t.at && (toast.value = null), 6e3);
		return () => clearTimeout(h);
	}, [t?.at]);
	if (!t || t.conv === current.value) return null;
	return /* @__PURE__ */ a("div", {
		class: "toast",
		role: "status",
		children: [/* @__PURE__ */ a("button", {
			class: "toast-body",
			onClick: () => {
				toast.value = null;
				searchQ.value = "";
				openConv(t.conv);
			},
			children: t.text.length > 160 ? `${t.text.slice(0, 160)}…` : t.text
		}), /* @__PURE__ */ a("button", {
			class: "icon",
			"aria-label": "Dismiss",
			onClick: () => toast.value = null,
			children: "×"
		})]
	});
}
function BellSelect({ conv, label }) {
	const mode = chatMode(conv.id);
	return /* @__PURE__ */ a("select", {
		class: `bell ${mode}`,
		"aria-label": label ?? `Notifications for ${convTitle(conv)}`,
		title: "Notifications for this chat",
		value: mode,
		onChange: (e) => setChatMode(conv.id, e.target.value),
		children: MODES.map((m) => /* @__PURE__ */ a("option", {
			value: m.id,
			children: [
				m.id === "mute" ? "🔕" : "🔔",
				" ",
				m.label
			]
		}, m.id))
	});
}
/** The three-dot menu beside a group: rename it, or delete it with everything in it. */
function GroupMenu({ c }) {
	const [at, setAt] = d(null);
	const [renaming, setRenaming] = d(false);
	const [deleting, setDeleting] = d(false);
	const [draft, setDraft] = d("");
	const btn = T(null);
	const box = T(null);
	const close = () => (setAt(null), setRenaming(false));
	A(() => {
		if (!at) return;
		const away = (e) => {
			const t = e.target;
			if (!box.current?.contains(t) && !btn.current?.contains(t)) close();
		};
		const key = (e) => e.key === "Escape" && (close(), btn.current?.focus());
		document.addEventListener("pointerdown", away, true);
		document.addEventListener("keydown", key);
		window.addEventListener("resize", close);
		return () => {
			document.removeEventListener("pointerdown", away, true);
			document.removeEventListener("keydown", key);
			window.removeEventListener("resize", close);
		};
	}, [at]);
	const canRename = canRenameGroup(c);
	const canDelete = canDeleteGroup(c);
	const saving = outbox.value.find((r) => r.type === "renconv" && r.conv === c.id);
	const open = () => {
		if (at) return close();
		const r = btn.current.getBoundingClientRect();
		setAt({
			top: Math.min(r.bottom + 4, window.innerHeight - 200),
			left: Math.max(8, Math.min(r.left, window.innerWidth - 240))
		});
	};
	return /* @__PURE__ */ a($, { children: [
		/* @__PURE__ */ a("button", {
			ref: btn,
			class: "side-more",
			title: `More for ${c.name}`,
			"aria-label": `More for ${c.name}`,
			"aria-haspopup": "menu",
			"aria-expanded": !!at,
			onClick: open,
			children: "⋮"
		}),
		at && /* @__PURE__ */ a("div", {
			ref: box,
			class: "menu",
			role: "menu",
			style: {
				top: `${at.top}px`,
				left: `${at.left}px`
			},
			children: renaming ? /* @__PURE__ */ a("form", {
				class: "menu-form",
				onSubmit: (e) => {
					e.preventDefault();
					renameGroup(c.id, draft);
					close();
				},
				children: [
					/* @__PURE__ */ a("label", {
						class: "small muted",
						for: `gname-${c.id}`,
						children: "Group name"
					}),
					/* @__PURE__ */ a("input", {
						id: `gname-${c.id}`,
						value: draft,
						maxLength: 80,
						required: true,
						onInput: (e) => setDraft(e.target.value),
						ref: (el) => void (el && document.activeElement !== el && el.focus())
					}),
					/* @__PURE__ */ a("div", {
						class: "menu-row",
						children: [/* @__PURE__ */ a("button", {
							class: "small primary",
							type: "submit",
							disabled: !draft.trim(),
							children: "Save"
						}), /* @__PURE__ */ a("button", {
							class: "small",
							type: "button",
							onClick: close,
							children: "Cancel"
						})]
					})
				]
			}) : /* @__PURE__ */ a($, { children: [canRename ? /* @__PURE__ */ a("button", {
				role: "menuitem",
				onClick: () => {
					setDraft(saving?.name ?? c.name);
					setRenaming(true);
				},
				children: ["Rename…", saving ? " (saving…)" : ""]
			}) : /* @__PURE__ */ a("div", {
				class: "menu-note",
				children: "Only someone in the group who can send, or an Admin, can rename it."
			}), canDelete ? /* @__PURE__ */ a("button", {
				role: "menuitem",
				class: "danger",
				onClick: () => (close(), setDeleting(true)),
				children: "Delete…"
			}) : /* @__PURE__ */ a("div", {
				class: "menu-note",
				children: "Only an Admin, or whoever made the group, can delete it."
			})] })
		}),
		deleting && /* @__PURE__ */ a(Members, {
			conv: c,
			startDeleting: true,
			onClose: () => setDeleting(false)
		})
	] });
}
function ConvList({ fold, title, items, empty, find }) {
	const unread = items.reduce((t, c) => t + (chatMode(c.id) === "mute" ? 0 : unreadOf(c.id)), 0);
	return /* @__PURE__ */ a(Fold, {
		id: fold,
		title,
		count: items.length,
		unread,
		open: !!find,
		children: items.length === 0 ? /* @__PURE__ */ a("p", {
			class: "side-empty",
			children: empty
		}) : /* @__PURE__ */ a("ul", {
			class: "side-list",
			children: items.map((c) => {
				const n = unreadOf(c.id);
				const at = mentionsOf(c.id);
				const typing = peers.value.some((p) => p.typing === c.id && !p.isMe);
				return /* @__PURE__ */ a("li", {
					class: "side-row",
					children: [
						/* @__PURE__ */ a("button", {
							class: `side-item ${current.value === c.id ? "active" : ""} ${n ? "unread" : ""}`,
							onClick: () => openConv(c.id),
							children: [
								c.kind === "group" ? /* @__PURE__ */ a("span", {
									class: "hash",
									"aria-hidden": "true",
									children: "#"
								}) : /* @__PURE__ */ a(StatusDot, { uid: c.members.find((u) => u !== me.value?.uid) ?? "" }),
								/* @__PURE__ */ a("span", {
									class: "grow",
									children: convTitle(c)
								}),
								typing && /* @__PURE__ */ a("span", {
									class: "typing-dot",
									title: "typing",
									children: "…"
								}),
								at > 0 && /* @__PURE__ */ a("span", {
									class: "badge at",
									title: `${at} mention${at === 1 ? "" : "s"}`,
									children: "@"
								}),
								chatMode(c.id) === "mute" && /* @__PURE__ */ a("span", {
									class: "muted-mark",
									title: "Muted",
									"aria-label": "muted",
									children: "🔕"
								}),
								n > 0 && /* @__PURE__ */ a("span", {
									class: `badge ${chatMode(c.id) === "mute" ? "quiet" : ""}`,
									children: n
								})
							]
						}),
						CALL_URL && myRole.value !== "reader" && c.kind === "dm" && /* @__PURE__ */ a(PersonCall, { uid: c.members.find((u) => u !== me.value?.uid) ?? "" }),
						c.kind === "group" && /* @__PURE__ */ a(GroupMenu, { c }),
						c.kind === "dm" && c.members.some((u) => u !== me.value?.uid) && /* @__PURE__ */ a(PersonMenu, { u: c.members.find((u) => u !== me.value?.uid) })
					]
				}, c.id);
			})
		})
	});
}
/** Which sidebar sections are folded, kept on this device. */
var folded = y((() => {
	try {
		return JSON.parse(localStorage.getItem("cm.fold") ?? "{}") ?? {};
	} catch {
		return {};
	}
})());
/** A sidebar section whose title folds and unfolds it; folded, it shows how many unread messages it holds. */
function Fold({ id, title, count, unread, open, extra, children }) {
	const shut = !open && !!folded.value[id];
	const toggle = () => {
		folded.value = {
			...folded.value,
			[id]: !shut
		};
		try {
			localStorage.setItem("cm.fold", JSON.stringify(folded.value));
		} catch {}
	};
	return /* @__PURE__ */ a("section", { children: [/* @__PURE__ */ a("h2", {
		class: "side-title",
		children: [
			/* @__PURE__ */ a("button", {
				class: "link side-toggle side-fold",
				"aria-expanded": !shut,
				title: shut ? `Show ${title}${count ? ` (${count})` : ""}` : `Hide ${title}`,
				onClick: toggle,
				children: [title, /* @__PURE__ */ a("span", {
					class: "fold-arrow",
					"aria-hidden": "true",
					children: shut ? "▸" : "▾"
				})]
			}),
			extra,
			shut && unread > 0 && /* @__PURE__ */ a("span", {
				class: "badge",
				children: unread
			})
		]
	}), !shut && children] });
}
/** The gear at the bottom of the sidebar: Notifications, and Admin for admins. */
function SettingsMenu({ onPick }) {
	const [at, setAt] = d(null);
	const btn = T(null);
	const box = T(null);
	const close = () => setAt(null);
	A(() => {
		if (!at) return;
		const away = (e) => {
			const t = e.target;
			if (!box.current?.contains(t) && !btn.current?.contains(t)) close();
		};
		const key = (e) => e.key === "Escape" && (close(), btn.current?.focus());
		document.addEventListener("pointerdown", away, true);
		document.addEventListener("keydown", key);
		window.addEventListener("resize", close);
		return () => {
			document.removeEventListener("pointerdown", away, true);
			document.removeEventListener("keydown", key);
			window.removeEventListener("resize", close);
		};
	}, [at]);
	const open = () => {
		if (at) return close();
		const r = btn.current.getBoundingClientRect();
		setAt({
			bottom: window.innerHeight - r.top + 4,
			left: Math.max(8, Math.min(r.left, window.innerWidth - 240))
		});
	};
	const pick = (d) => (close(), onPick(d));
	return /* @__PURE__ */ a($, { children: [/* @__PURE__ */ a("button", {
		ref: btn,
		class: "side-gear",
		title: "Settings",
		"aria-label": "Settings",
		"aria-haspopup": "menu",
		"aria-expanded": !!at,
		onClick: open,
		children: [/* @__PURE__ */ a("span", {
			"aria-hidden": "true",
			children: "⚙"
		}), " Settings"]
	}), at && /* @__PURE__ */ a("div", {
		ref: box,
		class: "menu",
		role: "menu",
		style: {
			bottom: `${at.bottom}px`,
			left: `${at.left}px`
		},
		children: [
			/* @__PURE__ */ a("div", {
				class: "menu-head",
				children: "Settings"
			}),
			/* @__PURE__ */ a("button", {
				role: "menuitem",
				onClick: () => pick("notify"),
				children: "Notifications"
			}),
			myRole.value === "admin" && /* @__PURE__ */ a("button", {
				role: "menuitem",
				onClick: () => pick("admin"),
				children: "Admin"
			})
		]
	})] });
}
/** The words of the search box that name a chat or a person (search operators like from: are left out). */
function nameFilter(q) {
	return q.split(/\s+/).filter((w) => w && !w.includes(":")).join(" ").toLowerCase();
}
function nameHas(name, find) {
	return !find || name.toLowerCase().includes(find);
}
function SystemBar() {
	const [inst, setInst] = d("");
	A(() => {
		installState().then(setInst, () => {});
	}, []);
	const pending = outbox.value.filter((r) => r.type === "post").length;
	return /* @__PURE__ */ a("div", {
		class: "sysbar",
		children: [
			!relayOnline.value && /* @__PURE__ */ a("p", {
				class: "warn",
				children: [
					"Nobody who can save messages (the owner or an Editor) has RoomTalk open, so new messages can't be saved yet. People here now still see them live. They stay on this device",
					pending ? ` (${pending} yours waiting)` : "",
					carried.value ? `, with ${carried.value} from others you heard,` : "",
					" and are saved as soon as one of them opens RoomTalk, even if the sender has left by then."
				]
			}),
			notifyState.value === "ask" && /* @__PURE__ */ a("button", {
				class: "link",
				onClick: () => void enableNotifications(),
				children: "Turn on notifications"
			}),
			inst === "available" && /* @__PURE__ */ a("button", {
				class: "link",
				onClick: () => void install().then(setInst),
				children: "Install as a desktop app"
			}),
			notice.value && /* @__PURE__ */ a("p", {
				class: "warn",
				children: notice.value
			})
		]
	});
}
function Dialog({ title, onClose, children }) {
	A(() => {
		const k = (e) => e.key === "Escape" && onClose();
		window.addEventListener("keydown", k);
		return () => window.removeEventListener("keydown", k);
	}, []);
	return /* @__PURE__ */ a("div", {
		class: "scrim",
		onClick: (e) => e.target === e.currentTarget && onClose(),
		children: /* @__PURE__ */ a("div", {
			class: "dialog",
			role: "dialog",
			"aria-modal": "true",
			"aria-label": title,
			children: [/* @__PURE__ */ a("div", {
				class: "dialog-head",
				children: [/* @__PURE__ */ a("h2", { children: title }), /* @__PURE__ */ a("button", {
					class: "icon",
					onClick: onClose,
					"aria-label": "Close",
					children: "×"
				})]
			}), children]
		})
	});
}
function PeoplePicker({ people, picked, setPicked }) {
	if (people.length === 0) return /* @__PURE__ */ a("p", {
		class: "muted",
		children: "Nobody else has opened the app yet. Invite people first."
	});
	return /* @__PURE__ */ a("ul", {
		class: "picker",
		children: people.map((u) => /* @__PURE__ */ a("li", { children: /* @__PURE__ */ a("label", { children: [
			/* @__PURE__ */ a("input", {
				type: "checkbox",
				checked: picked.includes(u),
				onChange: (e) => setPicked(e.target.checked ? [...picked, u] : picked.filter((x) => x !== u))
			}),
			/* @__PURE__ */ a("span", { children: nameOf(u) }),
			names.value[u]?.guest && /* @__PURE__ */ a("span", {
				class: "tag",
				children: "guest"
			})
		] }) }, u))
	});
}
function NewGroup({ people, onClose }) {
	const [name, setName] = d("");
	const [picked, setPicked] = d([]);
	const create = () => {
		if (!name.trim()) return;
		const id = createGroup(name, picked);
		onClose();
		waitFor(() => !!convs.value[id], () => openConv(id));
	};
	return /* @__PURE__ */ a(Dialog, {
		title: "New group",
		onClose,
		children: [
			/* @__PURE__ */ a("label", {
				class: "field",
				children: [/* @__PURE__ */ a("span", { children: "Group name" }), /* @__PURE__ */ a("input", {
					type: "text",
					maxLength: 80,
					value: name,
					onInput: (e) => setName(e.target.value),
					autoFocus: true
				})]
			}),
			/* @__PURE__ */ a("p", {
				class: "label",
				children: "Members"
			}),
			/* @__PURE__ */ a(PeoplePicker, {
				people,
				picked,
				setPicked
			}),
			/* @__PURE__ */ a("div", {
				class: "dialog-actions",
				children: [/* @__PURE__ */ a("button", {
					onClick: onClose,
					children: "Cancel"
				}), /* @__PURE__ */ a("button", {
					class: "primary",
					disabled: !name.trim(),
					onClick: create,
					children: "Create group"
				})]
			})
		]
	});
}
function NewDm({ people, onClose }) {
	return /* @__PURE__ */ a(Dialog, {
		title: "New message",
		onClose,
		children: people.length === 0 ? /* @__PURE__ */ a("p", {
			class: "muted",
			children: "Nobody else has opened the app yet. Invite people first."
		}) : /* @__PURE__ */ a("ul", {
			class: "picker",
			children: people.map((u) => /* @__PURE__ */ a("li", { children: /* @__PURE__ */ a("button", {
				class: "side-item",
				onClick: () => {
					const id = openDm(u);
					onClose();
					waitFor(() => !!convs.value[id], () => openConv(id));
				},
				children: [/* @__PURE__ */ a(StatusDot, { uid: u }), /* @__PURE__ */ a("span", {
					class: "grow",
					children: nameOf(u)
				})]
			}) }, u))
		})
	});
}
function Invite({ onClose }) {
	const [copied, setCopied] = d("");
	const isOwner = me.value?.isOwner;
	const copy = () => navigator.clipboard.writeText(ARTIFACT_URL).then(() => setCopied("Link copied"), () => setCopied("Copy isn't allowed here. Select the link and copy it."));
	return /* @__PURE__ */ a(Dialog, {
		title: "Invite people",
		onClose,
		children: [
			!ARTIFACT_URL && /* @__PURE__ */ a("p", {
				class: "warn",
				children: "This copy of Messenger doesn't know its own link yet. Open its page in Claude and copy the address from there, or finish the last step of the setup note."
			}),
			isOwner ? /* @__PURE__ */ a($, { children: [
				SHARE_PAGE && /* @__PURE__ */ a("p", { children: /* @__PURE__ */ a("a", {
					class: "btn primary",
					href: SHARE_PAGE,
					target: "_blank",
					rel: "noopener noreferrer",
					children: "Open the sharing page"
				}) }),
				/* @__PURE__ */ a("ol", {
					class: "steps",
					children: [
						/* @__PURE__ */ a("li", { children: [
							"On the page that opens in your browser, click ",
							/* @__PURE__ */ a("strong", { children: "Share" }),
							" (top right). If nothing opens, copy the link below into your browser."
						] }),
						/* @__PURE__ */ a("li", { children: [
							"Type the person's email and choose ",
							/* @__PURE__ */ a("strong", { children: "Can interact" }),
							". A free Claude account is enough, no organization needed."
						] }),
						/* @__PURE__ */ a("li", { children: "Send them the link below. They only open it and sign in to Claude; then they appear in the sidebar under Everyone else." })
					]
				}),
				/* @__PURE__ */ a("p", {
					class: "muted small",
					children: [
						"Messages are saved only while the owner or an Editor has RoomTalk open. To keep a room saving when you're away, choose ",
						/* @__PURE__ */ a("strong", { children: "Can edit" }),
						" ",
						"for one or two people you trust instead. An Editor can also change or delete the app itself, and publish a new version of it."
					]
				})
			] }) : /* @__PURE__ */ a("p", { children: "Only the owner can let new people in. Ask them to share the app with the person's email (\"Can interact\"), then send this link:" }),
			ARTIFACT_URL && /* @__PURE__ */ a("div", {
				class: "copy-row",
				children: [/* @__PURE__ */ a("code", {
					class: "selectable",
					children: ARTIFACT_URL
				}), /* @__PURE__ */ a("button", {
					onClick: copy,
					children: "Copy"
				})]
			}),
			copied && /* @__PURE__ */ a("p", {
				class: "muted small",
				children: copied
			})
		]
	});
}
function waitFor(cond, then, ms = 15e3) {
	const start = Date.now();
	const t = setInterval(() => {
		if (cond()) {
			clearInterval(t);
			then();
		} else if (Date.now() - start > ms) clearInterval(t);
	}, 150);
}
function Welcome() {
	return /* @__PURE__ */ a("main", {
		class: "main welcome",
		children: /* @__PURE__ */ a("div", {
			class: "center",
			children: [/* @__PURE__ */ a("h1", { children: "Welcome to RoomTalk" }), /* @__PURE__ */ a("p", {
				class: "muted",
				children: "Pick a conversation, start a group, or message someone from the sidebar."
			})]
		})
	});
}
var dayFmt = new Intl.DateTimeFormat(void 0, {
	weekday: "long",
	month: "long",
	day: "numeric"
});
var timeFmt = new Intl.DateTimeFormat(void 0, {
	hour: "numeric",
	minute: "2-digit"
});
function dayLabel(t) {
	const d = new Date(t);
	const today = /* @__PURE__ */ new Date();
	const y = /* @__PURE__ */ new Date(Date.now() - 864e5);
	if (d.toDateString() === today.toDateString()) return "Today";
	if (d.toDateString() === y.toDateString()) return "Yesterday";
	return dayFmt.format(d);
}
function ConvView({ conv }) {
	const uid = me.value.uid;
	const msgs = messagesOf(conv.id);
	const list = T(null);
	const [editing, setEditing] = d(null);
	const [thread, setThread] = d(null);
	const [showMembers, setShowMembers] = d(false);
	const [aboutDm, setAboutDm] = d(false);
	const [history, setHistory] = d("idle");
	const [catching, setCatching] = d(false);
	const [talking, setTalking] = d(false);
	const [dropping, setDropping] = d(false);
	const stick = T(true);
	const canShare = myRole.value !== "reader";
	const hasFiles = (e) => !!e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files");
	const onDragOver = (e) => {
		if (!canShare || !hasFiles(e)) return;
		e.preventDefault();
		if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
		if (!dropping) setDropping(true);
	};
	const onDragLeave = (e) => {
		const to = e.relatedTarget;
		if (!to || !e.currentTarget.contains(to)) setDropping(false);
	};
	const onDrop = (e) => {
		setDropping(false);
		if (!canShare || !hasFiles(e)) return;
		e.preventDefault();
		for (const f of Array.from(e.dataTransfer?.files ?? [])) sendFile(conv.id, f);
	};
	const onPaste = (e) => {
		const files = Array.from(e.clipboardData?.files ?? []);
		if (!canShare || files.length === 0) return;
		e.preventDefault();
		const stamp = (/* @__PURE__ */ new Date()).toISOString().slice(0, 16).replace("T", " ").replace(":", ".");
		for (const f of files) {
			const named = /^image\.(png|jpe?g|gif|webp)$/i.test(f.name) ? new File([f], `Pasted image ${stamp}.${f.name.split(".").pop()}`, { type: f.type }) : f;
			sendFile(conv.id, named);
		}
	};
	A(() => {
		const el = list.current;
		if (el && stick.current) el.scrollTop = el.scrollHeight;
	}, [msgs.length, msgs[msgs.length - 1]?.text]);
	A(() => {
		markRead(conv.id);
	}, [msgs.length]);
	const onScroll = () => {
		const el = list.current;
		if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
	};
	const ids = new Set(msgs.map((m) => m.id));
	const replies = /* @__PURE__ */ new Map();
	for (const m of msgs) if (m.thr && ids.has(m.thr)) {
		const l = replies.get(m.thr) ?? [];
		l.push(m);
		replies.set(m.thr, l);
	}
	const main = msgs.filter((m) => !(m.thr && ids.has(m.thr)));
	const parent = thread ? msgs.find((m) => m.id === thread) : void 0;
	const focus = focusMsg.value;
	A(() => {
		if (!focus) return;
		const m = msgs.find((x) => x.id === focus);
		if (!m) return;
		if (m.thr && ids.has(m.thr)) setThread(m.thr);
		stick.current = false;
		requestAnimationFrame(() => {
			const els = document.querySelectorAll(`[id="m-${focus}"]`);
			const el = els[els.length - 1];
			el?.scrollIntoView({ block: "center" });
			el?.classList.add("flash");
			setTimeout(() => el?.classList.remove("flash"), 2e3);
			focusMsg.value = null;
		});
	}, [focus, msgs.length]);
	const typers = peers.value.filter((p) => p.typing === conv.id && p.uid && p.uid !== uid).map((p) => nameOf(p.uid));
	const others = conv.members.filter((u) => u !== uid);
	let lastDay = "";
	let lastBy = "";
	let lastT = 0;
	return /* @__PURE__ */ a("main", {
		class: `main ${dropping ? "dropping" : ""}`,
		"aria-label": convTitle(conv),
		onDragOver,
		onDragLeave,
		onDrop,
		onPaste,
		children: [
			dropping && /* @__PURE__ */ a("div", {
				class: "drop-zone",
				"aria-hidden": "true",
				children: /* @__PURE__ */ a("span", { children: ["Drop to share in ", convTitle(conv)] })
			}),
			/* @__PURE__ */ a("header", {
				class: "conv-head",
				children: [
					/* @__PURE__ */ a("button", {
						class: "icon back",
						onClick: () => openConv(null),
						"aria-label": "Back to conversations",
						children: "‹"
					}),
					/* @__PURE__ */ a("div", {
						class: "grow",
						children: [/* @__PURE__ */ a("h1", { children: conv.id === claudeChat.value?.id ? "✨ @Claude" : conv.kind === "group" ? `# ${conv.name}` : convTitle(conv) }), /* @__PURE__ */ a("p", {
							class: "muted small",
							children: [conv.id === claudeChat.value?.id ? "Only you and Claude. Each answer uses your Claude usage" : conv.kind === "group" ? `${conv.members.length} member${conv.members.length === 1 ? "" : "s"}${conv.claude ? " and Claude" : ""}` : /* @__PURE__ */ a($, { children: [/* @__PURE__ */ a("span", {
								class: `st-text st-${statusOf(others[0] ?? "")}`,
								children: STATUS_LABEL[statusOf(others[0] ?? "")]
							}), conv.claude ? " · Claude is here" : ""] }), /* @__PURE__ */ a($, { children: [" · ", /* @__PURE__ */ a("button", {
								class: "link small",
								"aria-expanded": aboutDm,
								onClick: () => setAboutDm(!aboutDm),
								children: encrypts(conv.id) ? "🔒 Encrypted" : "🔓 Not encrypted yet"
							})] })]
						})]
					}),
					CALL_URL && myRole.value !== "reader" && /* @__PURE__ */ a(CallButton, { conv: conv.id }),
					hasConnectors() && /* @__PURE__ */ a("button", {
						class: "icon",
						title: "Use connectors: pick one of your connectors and what to do",
						"aria-label": "Use connectors",
						onClick: () => startAction("any", conv.id),
						children: "🔌"
					}),
					canAsk() && /* @__PURE__ */ a("button", {
						title: "A summary of this chat, shown only to you",
						onClick: () => setCatching(true),
						children: "✨ Catch me up"
					}),
					conv.claude && canAsk() && dictation() && myRole.value !== "reader" && /* @__PURE__ */ a("button", {
						"aria-pressed": talking,
						title: "Talk to Claude by voice: you speak, Claude answers aloud, and both stay in the chat as messages. It uses your Claude usage.",
						onClick: () => setTalking(!talking),
						children: ["🎙 ", talking ? "Stop talking" : "Talk to Claude"]
					}),
					canAsk() && myRole.value !== "reader" && conv.id !== claudeChat.value?.id && conv.members.includes(me.value?.uid ?? "") && /* @__PURE__ */ a("button", {
						title: conv.claude ? "Claude is in this chat but stays quiet until someone asks: the ✨ Ask Claude button or @Claude. Take Claude out; @Claude still works." : "Claude joins this chat and stays quiet until someone asks it (✨ Ask Claude beside Send, or @Claude). Each answer uses the asker's Claude usage.",
						onClick: () => setClaude(conv.id, !conv.claude),
						children: conv.claude ? "✨ Remove Claude" : "✨ Add Claude"
					}),
					/* @__PURE__ */ a(BellSelect, { conv }),
					conv.kind === "group" && conv.id !== claudeChat.value?.id && /* @__PURE__ */ a("button", {
						onClick: () => setShowMembers(true),
						children: "Members"
					})
				]
			}),
			catching && /* @__PURE__ */ a(CatchUpPanel, {
				conv,
				onClose: () => setCatching(false)
			}),
			aboutDm && /* @__PURE__ */ a("div", {
				class: "about-dm small",
				children: [
					encrypts(conv.id) && conv.kind === "group" ? /* @__PURE__ */ a("p", { children: "New messages here are encrypted on your device with this group's key, which only the members' devices hold. The app's database, and the page that saves messages, only hold scrambled text. When someone leaves or is taken out, the next message makes a new key, so they can't read what comes after." }) : encrypts(conv.id) ? /* @__PURE__ */ a("p", { children: [
						"New messages here are encrypted on your device for ",
						convTitle(conv),
						"'s devices and yours. The app's database, and the owner's page that saves messages, only hold scrambled text."
					] }) : /* @__PURE__ */ a("p", { children: [
						"Messages here are not encrypted yet: ",
						missingKeys(conv.members).map((u) => nameOf(u)).join(", ") || "you",
						" needs to open the latest version of RoomTalk once. After that, new messages are encrypted."
					] }),
					/* @__PURE__ */ a("p", {
						class: "muted",
						children: "Asking Claude here (✨, @Claude or Catch me up) sends the text you ask about to Claude from your device, outside this encryption. Nothing is sent unless you ask."
					}),
					/* @__PURE__ */ a("p", {
						class: "muted",
						children: [
							"Limits: who talks to whom, and when, is still visible. Files, reactions and posts shared from Claude are not encrypted. Someone who leaves keeps what they could already read. Each device has its own key kept in that browser; if the browser's site data is cleared, that device can't read older encrypted messages. Up to ",
							4,
							" devices per person."
						]
					}),
					/* @__PURE__ */ a("button", {
						class: "link",
						onClick: () => setAboutDm(false),
						children: "Close"
					})
				]
			}),
			/* @__PURE__ */ a("div", {
				class: "msgs",
				ref: list,
				onScroll,
				children: [
					/* @__PURE__ */ a("div", {
						class: "history",
						children: history === "done" ? /* @__PURE__ */ a("span", {
							class: "muted small",
							children: "Start of the conversation"
						}) : /* @__PURE__ */ a("button", {
							class: "link",
							disabled: history === "loading",
							onClick: () => {
								setHistory("loading");
								loadHistory(conv.id).then(() => setHistory("done"), () => setHistory("idle"));
							},
							children: history === "loading" ? "Loading…" : "Load earlier messages"
						})
					}),
					msgs.length === 0 && /* @__PURE__ */ a("p", {
						class: "muted center-text",
						children: "No messages yet. Say hello."
					}),
					main.map((m) => {
						const day = dayLabel(m.t);
						const showDay = day !== lastDay;
						const grouped = !showDay && !m.via && !m.ai && m.by === lastBy && m.t - lastT < 3e5;
						lastDay = day;
						lastBy = m.ai ? "" : m.by;
						lastT = m.t;
						return /* @__PURE__ */ a("div", { children: [showDay && /* @__PURE__ */ a("div", {
							class: "day",
							role: "separator",
							children: /* @__PURE__ */ a("span", { children: day })
						}), /* @__PURE__ */ a(MsgItem, {
							conv,
							m,
							grouped,
							editing: editing === m.id,
							setEditing,
							replies: replies.get(m.id),
							onThread: () => setThread(m.id)
						})] }, m.id);
					})
				]
			}),
			/* @__PURE__ */ a("div", {
				class: "typing",
				"aria-live": "polite",
				children: asking.value[conv.id] ? "✨ Claude is thinking…" : typers.length > 0 && `${typers.join(", ")} ${typers.length === 1 ? "is" : "are"} typing…`
			}),
			/* @__PURE__ */ a(Uploads, { conv: conv.id }),
			myRole.value === "reader" ? /* @__PURE__ */ a("p", {
				class: "composer muted small",
				children: "You're read-only in this app. An Admin can change your level from the menu beside your name in their sidebar."
			}) : /* @__PURE__ */ a($, { children: [talking && conv.claude && /* @__PURE__ */ a(Talk, {
				conv,
				onEnd: () => setTalking(false)
			}, conv.id), /* @__PURE__ */ a(Composer, {
				conv: conv.id,
				members: conv.members,
				group: conv.kind === "group",
				onSend: (t, c) => post(conv.id, t, void 0, c),
				onAsk: askHere(conv) ? (t) => askClaude(conv.id, t) : void 0
			})] }),
			showMembers && /* @__PURE__ */ a(Members, {
				conv,
				onClose: () => setShowMembers(false)
			}),
			parent && /* @__PURE__ */ a(ThreadPanel, {
				conv,
				parent,
				replies: replies.get(parent.id) ?? [],
				editing,
				setEditing,
				onClose: () => setThread(null)
			})
		]
	});
}
/** A message, or a call shown as one line. */
function MsgItem(props) {
	const m = props.m;
	const ev = m.del || m.ai || m.sealed ? null : callEvent(m.text);
	if (ev) return /* @__PURE__ */ a(CallNotice, {
		conv: props.conv.id,
		id: m.id,
		secret: ev.secret
	});
	return /* @__PURE__ */ a(MsgBody, { ...props });
}
/** A call's line in the chat, shown where it started: "Missed call from Ana", "Call · 12 min". */
function CallNotice({ conv, id, secret }) {
	const c = callsIn(conv).find((x) => x.secret === secret);
	if (!c || c.first !== id) return null;
	const l = callLine(c);
	const dm = convs.value[conv]?.kind === "dm";
	const all = dm || c.by === me.value?.uid;
	return /* @__PURE__ */ a("div", {
		id: `m-${id}`,
		class: `call-notice ${l.kind}`,
		role: "note",
		children: [
			/* @__PURE__ */ a(Phone, { tone: l.kind === "missed" ? "missed" : "ok" }),
			/* @__PURE__ */ a("span", { children: l.text }),
			/* @__PURE__ */ a("span", {
				class: "muted",
				children: timeFmt.format(c.at)
			}),
			l.kind !== "missed" && l.kind !== "done" && (inCall(c) || all) && myRole.value !== "reader" && (inCall(c) && !callLinked(secret) && CALL_URL ? /* @__PURE__ */ a("a", {
				class: "btn small",
				href: endLink(secret, all),
				target: "_blank",
				rel: "opener",
				title: dm ? "Ends the call for both of you. A small page opens in your browser and tells the call's tab to hang up." : all ? "Ends the call for everyone, because you started it. A small page opens in your browser and tells the call's tab." : "Takes you out of the call; it carries on for the others. A small page opens in your browser and tells the call's tab to hang up.",
				onClick: () => endCall(conv, secret, all),
				children: all ? "End call" : "Leave call"
			}) : /* @__PURE__ */ a("button", {
				class: "small",
				title: dm ? "Ends the call for both of you" : all ? "Ends the call for everyone, because you started it" : "Takes you out of the call; it carries on for the others",
				onClick: () => endCall(conv, secret, all),
				children: !inCall(c) && l.kind === "ringing" ? "Decline" : all ? "End call" : "Leave call"
			}))
		]
	});
}
function MsgBody({ conv, m, grouped = false, editing, setEditing, replies, onThread }) {
	const uid = me.value.uid;
	const mine = m.by === uid;
	const [picking, setPicking] = d(false);
	const [removing, setRemoving] = d(false);
	const [askOpen, setAskOpen] = d(false);
	const canAct = myRole.value !== "reader" && !m.pending && !m.del;
	const canAskHere = canAct && !m.sealed && canAsk();
	const canRemove = !mine && myRole.value === "admin" && !m.pending && !m.del && !!m.wk;
	const rx = m.del ? [] : reactionsOf(m);
	const last = replies?.[replies.length - 1];
	return /* @__PURE__ */ a("article", {
		id: `m-${m.id}`,
		class: `msg ${grouped ? "grouped" : ""} ${m.pending ? "pending" : ""}`,
		children: [
			m.ai ? /* @__PURE__ */ a("span", {
				class: "ai-avatar",
				"aria-hidden": "true",
				children: "✨"
			}) : !grouped ? /* @__PURE__ */ a(Avatar, {
				uid: m.by,
				size: 34
			}) : /* @__PURE__ */ a("span", {
				class: "gutter-time",
				children: timeFmt.format(m.t)
			}),
			/* @__PURE__ */ a("div", {
				class: "msg-body",
				children: [
					m.ai && /* @__PURE__ */ a("div", {
						class: "msg-meta",
						children: [
							/* @__PURE__ */ a("strong", { children: "Claude" }),
							/* @__PURE__ */ a("span", {
								class: "tag",
								title: "Claude answered because this person asked; it used their Claude usage",
								children: ["asked by ", nameOf(m.by)]
							}),
							/* @__PURE__ */ a("time", {
								dateTime: new Date(m.t).toISOString(),
								children: timeFmt.format(m.t)
							})
						]
					}),
					!grouped && !m.ai && /* @__PURE__ */ a("div", {
						class: "msg-meta",
						children: [
							/* @__PURE__ */ a("strong", { children: nameOf(m.by) }),
							names.value[m.by]?.guest && /* @__PURE__ */ a("span", {
								class: "tag",
								children: "guest"
							}),
							m.via === "claude" && /* @__PURE__ */ a("span", {
								class: "tag",
								title: "Shared from Claude",
								children: "via Claude"
							}),
							/* @__PURE__ */ a("time", {
								dateTime: new Date(m.t).toISOString(),
								children: timeFmt.format(m.t)
							})
						]
					}),
					m.del ? /* @__PURE__ */ a("p", {
						class: "muted deleted",
						children: m.mod ? "Removed by an admin" : "Message deleted"
					}) : editing ? /* @__PURE__ */ a(Composer, {
						conv: conv.id,
						members: conv.members,
						group: conv.kind === "group",
						initial: m.text,
						onSend: (t) => {
							editMsg(conv.id, m, t);
							setEditing(null);
						},
						onCancel: () => setEditing(null)
					}) : m.sealed === "opening" ? /* @__PURE__ */ a("p", {
						class: "muted small",
						children: "🔒 Opening…"
					}) : m.sealed === "locked" ? /* @__PURE__ */ a("p", {
						class: "muted small",
						children: "🔒 Encrypted before this device had a key. Open it on the device you used then."
					}) : m.text && /* @__PURE__ */ a(Markdown, { text: m.text }),
					m.card && !m.del && /* @__PURE__ */ a(LinkCardView, {
						c: m.card,
						by: m.by,
						t: m.t
					}),
					m.file && !m.del && /* @__PURE__ */ a(Attachment, { f: m.file }),
					m.ed && !m.del && /* @__PURE__ */ a("span", {
						class: "muted small",
						children: "(edited)"
					}),
					mine && !m.ai && !m.del && /* @__PURE__ */ a(Tick, {
						conv,
						m
					}),
					m.pending && !m.failed && /* @__PURE__ */ a("span", {
						class: "muted small",
						children: relayOnline.value ? "Sending…" : "Not saved yet: waiting for the owner or an Editor to open RoomTalk"
					}),
					m.failed && /* @__PURE__ */ a("span", {
						class: "error small",
						children: [
							"Not saved: ",
							m.failed,
							".",
							" ",
							/* @__PURE__ */ a("button", {
								class: "link",
								onClick: () => retry(m.id),
								children: "Retry"
							}),
							" ",
							/* @__PURE__ */ a("button", {
								class: "link",
								onClick: () => discard(m.id),
								children: "Remove"
							})
						]
					}),
					(rx.length > 0 || picking) && /* @__PURE__ */ a("div", {
						class: "reactions",
						children: [rx.map(([e, us]) => /* @__PURE__ */ a("button", {
							class: `chip ${us.includes(uid) ? "on" : ""}`,
							title: us.map((u) => nameOf(u)).join(", "),
							"aria-label": `${e} ${us.length}: ${us.map((u) => nameOf(u)).join(", ")}`,
							"aria-pressed": us.includes(uid),
							disabled: !canAct,
							onClick: () => toggleReact(conv.id, m, e),
							children: [
								e,
								" ",
								us.length
							]
						}, e)), picking && REACTIONS.map((e) => /* @__PURE__ */ a("button", {
							class: "chip pick",
							"aria-label": `React with ${e}`,
							onClick: () => {
								toggleReact(conv.id, m, e);
								setPicking(false);
							},
							children: e
						}, "p" + e))]
					}),
					replies && replies.length > 0 && onThread && /* @__PURE__ */ a("button", {
						class: "link small replies",
						onClick: onThread,
						children: [
							replies.length,
							" ",
							replies.length === 1 ? "reply" : "replies",
							last && /* @__PURE__ */ a("span", {
								class: "muted",
								children: [" · last ", dayLabel(last.t) === "Today" ? timeFmt.format(last.t) : dayLabel(last.t)]
							})
						]
					})
				]
			}),
			removing && canRemove && /* @__PURE__ */ a("div", {
				class: "confirm-box small",
				children: [
					"Remove this message by ",
					nameOf(m.by),
					" for everyone? It's noted in the moderation log.",
					" ",
					/* @__PURE__ */ a("button", {
						class: "danger",
						onClick: () => {
							setRemoving(false);
							deleteMsg(conv.id, m);
						},
						children: "Remove"
					}),
					" ",
					/* @__PURE__ */ a("button", {
						onClick: () => setRemoving(false),
						children: "Cancel"
					})
				]
			}),
			askOpen && canAskHere && /* @__PURE__ */ a(AskForm, {
				conv,
				m,
				onClose: () => setAskOpen(false),
				onAsked: () => {
					setAskOpen(false);
					if (!m.thr) onThread?.();
				}
			}),
			!editing && (canAct || mine && !m.pending && !m.del) && /* @__PURE__ */ a("div", {
				class: "msg-tools",
				children: [
					canAskHere && /* @__PURE__ */ a("button", {
						class: "icon",
						title: "Ask Claude about this",
						"aria-label": "Ask Claude about this message",
						"aria-expanded": askOpen,
						onClick: () => setAskOpen(!askOpen),
						children: "✨"
					}),
					canAct && /* @__PURE__ */ a("button", {
						class: "icon",
						title: "React",
						"aria-label": "Add a reaction",
						"aria-expanded": picking,
						onClick: () => setPicking(!picking),
						children: "☺"
					}),
					hasConnectors() && !m.del && !m.sealed && !!m.text && /* @__PURE__ */ a("button", {
						class: "icon",
						title: "Use connectors with this message",
						"aria-label": "Use connectors with this message",
						onClick: () => startAction("any", conv.id, m.text),
						children: "🔌"
					}),
					canAct && onThread && /* @__PURE__ */ a("button", {
						class: "icon",
						title: "Reply in thread",
						"aria-label": "Reply in thread",
						onClick: onThread,
						children: "💬"
					}),
					mine && !m.pending && !m.del && /* @__PURE__ */ a($, { children: [!m.sealed && /* @__PURE__ */ a("button", {
						class: "icon",
						title: "Edit",
						"aria-label": "Edit message",
						onClick: () => setEditing(m.id),
						children: "✎"
					}), /* @__PURE__ */ a("button", {
						class: "icon",
						title: "Delete",
						"aria-label": "Delete message",
						onClick: () => deleteMsg(conv.id, m),
						children: "🗑"
					})] }),
					canRemove && /* @__PURE__ */ a("button", {
						class: "icon",
						title: "Remove (admin)",
						"aria-label": "Remove message as admin",
						onClick: () => setRemoving(true),
						children: "🗑"
					})
				]
			})
		]
	});
}
/** Ask Claude about one message: only that message and the question are sent. */
function AskForm({ conv, m, onClose, onAsked }) {
	const [q, setQ] = d("");
	const what = m.file ? "this file's name and size (not its contents)" : m.card ? "this message and its link card (Claude can't open the link)" : "this message";
	return /* @__PURE__ */ a("form", {
		class: "ask-form small",
		onSubmit: (e) => {
			e.preventDefault();
			if (!q.trim()) return;
			askAboutMsg(conv.id, m, q);
			onAsked();
		},
		children: [
			/* @__PURE__ */ a("label", {
				class: "field",
				children: ["Ask Claude about this", /* @__PURE__ */ a("input", {
					type: "text",
					autoFocus: true,
					maxLength: 300,
					placeholder: "e.g. Summarize it, or what should we decide?",
					value: q,
					onInput: (e) => setQ(e.target.value)
				})]
			}),
			/* @__PURE__ */ a("p", {
				class: "muted",
				children: [
					"Claude gets only ",
					what,
					", plus your question. The answer is posted in the thread for everyone here, marked as asked by you. It uses your Claude usage.",
					encrypts(conv.id) && " This chat is encrypted: asking sends this message's text to Claude, outside the encryption."
				]
			}),
			/* @__PURE__ */ a("div", {
				class: "row",
				children: [/* @__PURE__ */ a("button", {
					type: "submit",
					class: "primary",
					disabled: !q.trim(),
					children: "Ask"
				}), /* @__PURE__ */ a("button", {
					type: "button",
					onClick: onClose,
					children: "Cancel"
				})]
			})
		]
	});
}
/** Catch me up: a summary only the asker sees. */
function CatchUpPanel({ conv, onClose }) {
	const [state, setState] = d("ready");
	const go = () => {
		setState("working");
		catchUp(conv.id).then((r) => setState(r ?? "ready"));
	};
	return /* @__PURE__ */ a("div", {
		class: "catchup small",
		role: "region",
		"aria-label": "Catch me up",
		children: [
			/* @__PURE__ */ a("div", {
				class: "row",
				children: [/* @__PURE__ */ a("strong", {
					class: "grow",
					children: "✨ Catch me up"
				}), /* @__PURE__ */ a("button", {
					class: "icon",
					"aria-label": "Close",
					onClick: onClose,
					children: "✕"
				})]
			}),
			state === "ready" && /* @__PURE__ */ a($, { children: [/* @__PURE__ */ a("p", {
				class: "muted",
				children: ["Claude summarizes your unread messages here (or the latest ones, if you're up to date), at most 80 messages. Only you see the summary; nothing is posted. It reads more than a single ask, so it uses more of your Claude usage.", encrypts(conv.id) && " This chat is encrypted: this sends those messages' text to Claude, outside the encryption."]
			}), /* @__PURE__ */ a("button", {
				class: "primary",
				onClick: go,
				children: "Summarize"
			})] }),
			state === "working" && /* @__PURE__ */ a("p", {
				class: "muted",
				children: "Claude is reading…"
			}),
			typeof state === "object" && /* @__PURE__ */ a($, { children: [
				/* @__PURE__ */ a("p", {
					class: "muted",
					children: state.count === 0 ? "" : state.since === "unread" ? `Your ${state.count} unread messages:` : `The last ${state.count} messages:`
				}),
				/* @__PURE__ */ a(Markdown, { text: state.text }),
				/* @__PURE__ */ a("p", {
					class: "muted",
					children: "Only you see this."
				}),
				/* @__PURE__ */ a("button", {
					onClick: go,
					children: "Again"
				})
			] })
		]
	});
}
function ThreadPanel({ conv, parent, replies, editing, setEditing, onClose }) {
	const list = T(null);
	A(() => {
		const el = list.current;
		if (el) el.scrollTop = el.scrollHeight;
	}, [replies.length]);
	return /* @__PURE__ */ a("aside", {
		class: "thread",
		"aria-label": "Thread",
		children: [
			/* @__PURE__ */ a("header", {
				class: "conv-head",
				children: [/* @__PURE__ */ a("div", {
					class: "grow",
					children: [/* @__PURE__ */ a("h2", { children: "Thread" }), /* @__PURE__ */ a("p", {
						class: "muted small",
						children: conv.kind === "group" ? `# ${conv.name}` : convTitle(conv)
					})]
				}), /* @__PURE__ */ a("button", {
					class: "icon",
					onClick: onClose,
					"aria-label": "Close thread",
					children: "✕"
				})]
			}),
			/* @__PURE__ */ a("div", {
				class: "msgs",
				ref: list,
				children: [
					/* @__PURE__ */ a(MsgItem, {
						conv,
						m: parent,
						editing: editing === parent.id,
						setEditing
					}),
					/* @__PURE__ */ a("div", {
						class: "day",
						role: "separator",
						children: /* @__PURE__ */ a("span", { children: [
							replies.length,
							" ",
							replies.length === 1 ? "reply" : "replies"
						] })
					}),
					replies.map((r) => /* @__PURE__ */ a(MsgItem, {
						conv,
						m: r,
						editing: editing === r.id,
						setEditing
					}, r.id))
				]
			}),
			myRole.value === "reader" ? /* @__PURE__ */ a("p", {
				class: "composer muted small",
				children: "You're read-only in this app."
			}) : !parent.pending && /* @__PURE__ */ a(Composer, {
				conv: `${conv.id}~${parent.id}`,
				attachConv: conv.id,
				members: conv.members,
				group: conv.kind === "group",
				onSend: (t, c) => post(conv.id, t, parent.id, c),
				onAsk: askHere(conv) ? (t) => askClaude(conv.id, t, parent.id) : void 0
			})
		]
	});
}
function cardIcon(k) {
	return k === "chat" || k === "private-chat" ? "💬" : k === "doc" ? "📝" : k === "project" ? "📁" : k === "artifact" ? "🧩" : "🔗";
}
function CardForm({ url, start, open, onOpen, onSkip, onDone }) {
	const found = classifyLink(url);
	const [kind, setKind] = d(start?.kind ?? found?.kind ?? "other");
	const [title, setTitle] = d(start?.title ?? "");
	const [desc, setDesc] = d(start?.desc ?? "");
	const [paste, setPaste] = d("");
	const [busy, setBusy] = d("");
	if (!found) return null;
	if (!open) return /* @__PURE__ */ a("div", {
		class: "card-chip",
		children: [
			/* @__PURE__ */ a("span", {
				class: "grow",
				children: [
					cardIcon(found.kind),
					" ",
					found.label,
					" link. Add a card so people know what it is?"
				]
			}),
			/* @__PURE__ */ a("button", {
				class: "link small",
				onClick: onOpen,
				children: "Add a card"
			}),
			/* @__PURE__ */ a("button", {
				class: "link small",
				onClick: () => onSkip(url),
				children: "No thanks"
			})
		]
	});
	const sample = platform()?.caps.sample;
	const summarize = async () => {
		if (!sample || !paste.trim()) return;
		setBusy("working");
		try {
			const r = await sample(`Summarize the following text in at most two short sentences for a chat link card. Reply with the summary only.\n\n<text>\n${paste.slice(0, 2e4)}\n</text>`, {
				modelTier: "quick",
				cache: false
			});
			setDesc(r.text.trim().slice(0, 300));
			setBusy("");
		} catch (e) {
			setBusy(`Couldn't summarize (${e?.code ?? "error"}).`);
		}
	};
	return /* @__PURE__ */ a("form", {
		class: "card-form",
		onSubmit: (e) => {
			e.preventDefault();
			onDone({
				url,
				kind,
				title: title.trim().slice(0, 120),
				desc: desc.trim().slice(0, 300)
			});
		},
		children: [
			/* @__PURE__ */ a("div", {
				class: "row",
				children: [/* @__PURE__ */ a("label", { children: [
					"Kind",
					" ",
					/* @__PURE__ */ a("select", {
						value: kind,
						onChange: (e) => setKind(e.target.value),
						children: found.kind === "artifact" ? /* @__PURE__ */ a($, { children: [/* @__PURE__ */ a("option", {
							value: "artifact",
							children: "Artifact"
						}), /* @__PURE__ */ a("option", {
							value: "doc",
							children: "Claude Doc"
						})] }) : /* @__PURE__ */ a("option", {
							value: found.kind,
							children: CARD_KINDS[found.kind]
						})
					})
				] }), /* @__PURE__ */ a("span", {
					class: "muted small grow card-url",
					children: url
				})]
			}),
			/* @__PURE__ */ a("input", {
				placeholder: "Title",
				maxLength: 120,
				value: title,
				onInput: (e) => setTitle(e.target.value),
				"aria-label": "Card title"
			}),
			/* @__PURE__ */ a("input", {
				placeholder: "One-line description",
				maxLength: 300,
				value: desc,
				onInput: (e) => setDesc(e.target.value),
				"aria-label": "Card description"
			}),
			sample && /* @__PURE__ */ a("details", { children: [
				/* @__PURE__ */ a("summary", {
					class: "small",
					children: "Summarize text from the chat"
				}),
				/* @__PURE__ */ a("textarea", {
					rows: 3,
					placeholder: "Paste text from the chat or page here",
					value: paste,
					onInput: (e) => setPaste(e.target.value),
					"aria-label": "Text to summarize"
				}),
				/* @__PURE__ */ a("button", {
					type: "button",
					onClick: () => void summarize(),
					disabled: !paste.trim() || busy === "working",
					children: busy === "working" ? "Summarizing…" : "Summarize"
				}),
				busy && busy !== "working" && /* @__PURE__ */ a("span", {
					class: "error small",
					children: [" ", busy]
				})
			] }),
			/* @__PURE__ */ a("div", {
				class: "row",
				children: [
					/* @__PURE__ */ a("span", { class: "grow" }),
					/* @__PURE__ */ a("button", {
						type: "button",
						onClick: () => onSkip(url),
						children: "No card"
					}),
					/* @__PURE__ */ a("button", {
						class: "primary",
						type: "submit",
						children: "Use card"
					})
				]
			})
		]
	});
}
function LinkCardView({ c, by, t }) {
	return /* @__PURE__ */ a("div", {
		class: "link-card",
		children: [
			/* @__PURE__ */ a("div", {
				class: "link-card-head",
				children: [/* @__PURE__ */ a("span", {
					"aria-hidden": "true",
					children: cardIcon(c.kind)
				}), /* @__PURE__ */ a("span", {
					class: "muted small",
					children: CARD_KINDS[c.kind]
				})]
			}),
			c.title && /* @__PURE__ */ a("strong", { children: c.title }),
			c.desc && /* @__PURE__ */ a("p", { children: c.desc }),
			/* @__PURE__ */ a("p", {
				class: "muted small",
				children: [
					"Shared by ",
					nameOf(by),
					" · ",
					dayLabel(t)
				]
			}),
			/* @__PURE__ */ a("a", {
				href: c.url,
				target: "_blank",
				rel: "noopener noreferrer",
				children: "Open in Claude"
			}),
			c.kind === "chat" ? /* @__PURE__ */ a("p", {
				class: "muted small",
				children: "Shared chats are snapshots; anyone with the link and access in Claude can open it."
			}) : by === me.value?.uid ? /* @__PURE__ */ a("p", {
				class: "muted small",
				children: "Only people you add in Claude's Share dialog (Share → invite) can open it."
			}) : /* @__PURE__ */ a("p", {
				class: "muted small",
				children: [
					"If it doesn't open, ask ",
					nameOf(by),
					" to add you in Claude's Share dialog."
				]
			})
		]
	});
}
/**
* Talk to Claude by voice. Claude's own speech-to-text hears you (dictation) and
* its voice answers (tts); a pause after you speak sends what you said. Each turn
* is an ordinary message in the chat and Claude's ordinary one reply. Where the
* view has no voice, the answer is only shown.
*/
function Talk({ conv, onEnd }) {
	const d$1 = dictation();
	const t = tts();
	const [phase, setPhase] = d("idle");
	const [partial, setPartial] = d("");
	const [heard, setHeard] = d("");
	const [note, setNote] = d("");
	const st = T({
		heard: "",
		phase: "idle",
		timer: 0,
		alive: true
	});
	const go = (p) => {
		st.current.phase = p;
		setPhase(p);
	};
	const listen = (fromClick) => {
		if (!d$1 || !st.current.alive) return;
		setNote("");
		d$1.start().then(() => go("listening"), (e) => {
			go("idle");
			setNote(e?.code === "not_granted" ? "The microphone isn't allowed for this page. You can allow it in the page's Permissions menu." : fromClick ? "Couldn't start listening. Try again." : "Tap the microphone to speak again.");
		});
	};
	const send = async () => {
		clearTimeout(st.current.timer);
		const said = st.current.heard.trim();
		if (!said || st.current.phase === "thinking") return;
		st.current.heard = "";
		setHeard("");
		setPartial("");
		go("thinking");
		await d$1?.stop().catch(() => {});
		const answer = await voiceAsk(conv.id, said);
		if (!st.current.alive) return;
		if (!answer) {
			go("idle");
			return setNote("Claude didn't answer. Tap the microphone to try again.");
		}
		if (t) {
			go("speaking");
			await t.speak(speakable(answer)).catch((e) => {
				if (e?.code === "not_granted") setNote("Reading aloud is turned off for this page; the answer is in the chat.");
			});
			if (!st.current.alive) return;
		}
		listen(false);
	};
	A(() => {
		if (!d$1) return;
		const cur = st.current;
		cur.alive = true;
		const u1 = d$1.onPartial((e) => cur.phase === "listening" && setPartial(e.text));
		const u2 = d$1.onFinal((e) => {
			if (cur.phase !== "listening" || !e.text.trim()) return;
			cur.heard = `${cur.heard} ${e.text.trim()}`.trim();
			setHeard(cur.heard);
			setPartial("");
			clearTimeout(cur.timer);
			cur.timer = setTimeout(() => void send(), 1800);
		});
		const u3 = d$1.onState((e) => {
			if (e.state === "idle" && cur.phase === "listening") {
				if (cur.heard.trim()) send();
				else go("idle");
			}
		});
		return () => {
			cur.alive = false;
			clearTimeout(cur.timer);
			u1();
			u2();
			u3();
			d$1.stop().catch(() => {});
			Promise.resolve(t?.stop()).catch(() => {});
		};
	}, [d$1]);
	if (!d$1) return null;
	return /* @__PURE__ */ a("div", {
		class: `talk ${phase}`,
		role: "group",
		"aria-label": "Talking to Claude",
		children: [
			/* @__PURE__ */ a("button", {
				class: `talk-mic ${phase === "listening" ? "on" : ""}`,
				"aria-pressed": phase === "listening",
				disabled: phase === "thinking",
				title: phase === "listening" ? "Stop listening" : phase === "speaking" ? "Stop Claude and speak" : "Speak to Claude",
				onClick: () => {
					if (phase === "listening") {
						if (st.current.heard.trim()) send();
						else d$1.stop().catch(() => {});
					} else {
						if (phase === "speaking") Promise.resolve(t?.stop()).catch(() => {});
						listen(true);
					}
				},
				children: phase === "listening" ? "■" : "🎙"
			}),
			/* @__PURE__ */ a("div", {
				class: "talk-text",
				children: [
					/* @__PURE__ */ a("strong", { children: phase === "listening" ? "Listening…" : phase === "thinking" ? "✨ Claude is thinking…" : phase === "speaking" ? "✨ Claude is speaking…" : "Tap the microphone and speak to Claude" }),
					(heard || partial) && /* @__PURE__ */ a("span", {
						class: "small",
						children: `${heard} ${partial}`.trim()
					}),
					note && /* @__PURE__ */ a("span", {
						class: "small warn-text",
						children: note
					}),
					!t && /* @__PURE__ */ a("span", {
						class: "small muted",
						children: "Claude's voice isn't available in this view, so answers are shown in the chat."
					})
				]
			}),
			phase === "listening" && heard && /* @__PURE__ */ a("button", {
				class: "primary",
				onClick: () => void send(),
				children: "Send"
			}),
			/* @__PURE__ */ a("button", {
				onClick: onEnd,
				children: "End"
			})
		]
	});
}
/** Sending, sent, delivered or read: a mark on your own messages. */
function Tick({ conv, m }) {
	if (m.failed) return null;
	if (m.pending) return /* @__PURE__ */ a("span", {
		class: "tick wait",
		title: "Sending: not saved yet",
		"aria-label": "Sending",
		children: "🕓"
	});
	const r = receiptOf(conv.id, m);
	if (!r) return null;
	const names = (us) => us.map((u) => nameOf(u)).join(", ");
	const dm = conv.kind === "dm";
	const title = r.state === "read" ? dm ? "Read" : `Read by everyone: ${names(r.read)}` : r.state === "delivered" ? dm ? "Delivered: on their device, not read yet" : [`Delivered to everyone`, r.read.length ? `read by ${names(r.read)}` : ""].filter(Boolean).join("; ") : dm ? "Sent: saved, not on their device yet" : [
		"Sent",
		r.read.length ? `read by ${names(r.read)}` : "",
		r.got.length ? `delivered to ${names(r.got)}` : "",
		`not yet: ${names(r.not)}`
	].filter(Boolean).join("; ");
	return /* @__PURE__ */ a("span", {
		class: `tick ${r.state}`,
		title,
		"aria-label": r.state === "read" ? "Read" : r.state === "delivered" ? "Delivered" : "Sent",
		children: r.state === "sent" ? "✓" : "✓✓"
	});
}
/** Show the Ask Claude button: Claude was added to this chat (your own Claude chat asks on every message anyway). */
function askHere(conv) {
	return !!conv.claude && !isSoloClaude(conv.id) && canAsk() && myRole.value !== "reader";
}
function Composer({ conv, attachConv, members = [], group = false, initial = "", onSend, onAsk, onCancel }) {
	const [card, setCard] = d(null);
	const [cardOpen, setCardOpen] = d(false);
	const [skipped, setSkipped] = d([]);
	const draftKey = `cm.draft.${conv}`;
	const uid = me.value?.uid;
	const people = members.filter((u) => u !== uid).map((u) => ({
		uid: u,
		name: nameOf(u)
	}));
	const [caret, setCaret] = d(0);
	const [pick, setPick] = d(0);
	const [hide, setHide] = d(false);
	const [text, setText] = d(() => {
		if (initial) return fromTokens(initial, nameOf);
		try {
			return localStorage.getItem(draftKey) ?? "";
		} catch {
			return "";
		}
	});
	const ta = T(null);
	A(() => {
		const el = ta.current;
		if (!el) return;
		el.style.height = "auto";
		el.style.height = Math.min(el.scrollHeight, 200) + "px";
	}, [text]);
	const save = (v) => {
		if (initial) return;
		try {
			if (v) localStorage.setItem(draftKey, v);
			else localStorage.removeItem(draftKey);
		} catch {}
	};
	const send = () => {
		if (!text.trim()) return;
		const t = toTokens(text, people, group);
		onSend(t, card && t.includes(card.url) ? card : void 0);
		setText("");
		save("");
		setCard(null);
		setCardOpen(false);
	};
	const ask = () => {
		if (!text.trim() || !onAsk) return;
		onAsk(toTokens(text, people, group));
		setText("");
		save("");
		setCard(null);
		setCardOpen(false);
	};
	const claudeLink = initial ? void 0 : findLinks(text).find((u) => classifyLink(u) && !skipped.includes(u));
	const query = activeQuery(text, caret);
	const options = query && !hide ? [
		...people.filter((p) => p.name.toLowerCase().startsWith(query.q.toLowerCase())),
		...group && "everyone".startsWith(query.q.toLowerCase()) ? [{
			uid: "all",
			name: "everyone"
		}] : [],
		...!initial && canAsk() && "claude".startsWith(query.q.toLowerCase()) ? [{
			uid: "claude",
			name: "Claude"
		}] : []
	].slice(0, 8) : [];
	const choose = (w) => {
		if (!query) return;
		const v = `${text.slice(0, query.start)}@${w.name} ${text.slice(caret)}`;
		const at = query.start + w.name.length + 2;
		setText(v);
		save(v);
		setCaret(at);
		setPick(0);
		requestAnimationFrame(() => {
			ta.current?.focus();
			ta.current?.setSelectionRange(at, at);
		});
	};
	return /* @__PURE__ */ a("div", {
		class: `composer ${initial ? "editing" : ""}`,
		children: [
			!initial && (cardOpen || claudeLink && card?.url !== claudeLink) && /* @__PURE__ */ a(CardForm, {
				url: card?.url ?? claudeLink,
				start: card,
				open: cardOpen,
				onOpen: () => setCardOpen(true),
				onSkip: (u) => {
					setSkipped([...skipped, u]);
					setCard(null);
					setCardOpen(false);
				},
				onDone: (c) => {
					setCard(c);
					setCardOpen(false);
				}
			}, card?.url ?? claudeLink),
			!initial && card && !cardOpen && text.includes(card.url) && /* @__PURE__ */ a("div", {
				class: "card-chip",
				children: [
					/* @__PURE__ */ a("span", {
						class: "grow",
						children: [
							cardIcon(card.kind),
							" Card: ",
							card.title || CARD_KINDS[card.kind]
						]
					}),
					/* @__PURE__ */ a("button", {
						class: "link small",
						onClick: () => setCardOpen(true),
						children: "Edit"
					}),
					/* @__PURE__ */ a("button", {
						class: "icon",
						"aria-label": "Remove card",
						onClick: () => setCard(null),
						children: "✕"
					})
				]
			}),
			!initial && canAsk() && callsClaude(text) && /* @__PURE__ */ a("p", {
				class: "ask-hint small",
				children: [
					"✨ Claude will reply once, reading only the last ",
					8,
					" messages ",
					attachConv ? "of this thread" : "here",
					". It uses your Claude usage.",
					encrypts(attachConv ?? conv) && " This sends those messages' text to Claude, outside this chat's encryption."
				]
			}),
			options.length > 0 && /* @__PURE__ */ a("ul", {
				class: "mention-list",
				role: "listbox",
				"aria-label": "Mention someone",
				children: options.map((w, k) => /* @__PURE__ */ a("li", {
					role: "option",
					"aria-selected": k === pick,
					children: /* @__PURE__ */ a("button", {
						class: k === pick ? "on" : "",
						onMouseDown: (e) => {
							e.preventDefault();
							choose(w);
						},
						children: [
							"@",
							w.name,
							w.uid === "all" && /* @__PURE__ */ a("span", {
								class: "muted small",
								children: " notify the whole group"
							}),
							w.uid === "claude" && /* @__PURE__ */ a("span", {
								class: "muted small",
								children: " one reply from Claude, using your Claude usage"
							})
						]
					})
				}, w.uid))
			}),
			/* @__PURE__ */ a("textarea", {
				ref: ta,
				rows: 1,
				maxLength: MAX_TEXT,
				value: text,
				placeholder: initial ? "" : "Write a message. Markdown works: **bold**, *italic*, `code`.",
				"aria-label": "Message",
				autoFocus: !!initial,
				onInput: (e) => {
					const el = e.target;
					const v = el.value;
					setCaret(el.selectionStart ?? v.length);
					setPick(0);
					setHide(false);
					setText(v);
					save(v);
					if (!initial && v) typing(attachConv ?? conv);
				},
				onKeyUp: (e) => {
					if (e.key.startsWith("Arrow") && options.length === 0) setCaret(e.target.selectionStart ?? 0);
				},
				onClick: (e) => setCaret(e.target.selectionStart ?? 0),
				onKeyDown: (e) => {
					if (options.length > 0 && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
						e.preventDefault();
						setPick((pick + (e.key === "ArrowDown" ? 1 : options.length - 1)) % options.length);
						return;
					}
					if (options.length > 0 && (e.key === "Tab" || e.key === "Enter" && !e.shiftKey)) {
						e.preventDefault();
						choose(options[Math.min(pick, options.length - 1)]);
						return;
					}
					if (options.length > 0 && e.key === "Escape") {
						setHide(true);
						return;
					}
					if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
						e.preventDefault();
						send();
					} else if (e.key === "Escape" && onCancel) onCancel();
				}
			}),
			/* @__PURE__ */ a(EmojiMenu, { onPick: (e) => {
				const el = ta.current;
				const at = el ? [el.selectionStart ?? text.length, el.selectionEnd ?? text.length] : [text.length, text.length];
				const v = (text.slice(0, at[0]) + e + text.slice(at[1])).slice(0, MAX_TEXT);
				const pos = Math.min(at[0] + e.length, v.length);
				setText(v);
				save(v);
				setCaret(pos);
				requestAnimationFrame(() => {
					el?.focus();
					el?.setSelectionRange(pos, pos);
				});
			} }),
			!initial && !attachConv && /* @__PURE__ */ a(Attach, { conv }),
			!initial && /* @__PURE__ */ a(Dictate, { onText: (t) => setText((cur) => {
				const v = cur ? `${cur.replace(/\s+$/, "")} ${t}` : t;
				save(v);
				return v;
			}) }),
			onCancel && /* @__PURE__ */ a("button", {
				onClick: onCancel,
				children: "Cancel"
			}),
			onAsk && /* @__PURE__ */ a("button", {
				class: "ask-btn",
				onClick: ask,
				disabled: !text.trim(),
				title: "Send this as a question for Claude. Everyone sees it, and Claude answers with one message, reading the last few messages. It uses your Claude usage.",
				children: "✨ Ask Claude"
			}),
			/* @__PURE__ */ a("button", {
				class: "primary",
				onClick: send,
				disabled: !text.trim(),
				children: initial ? "Save" : "Send"
			})
		]
	});
}
var EMOJI = [
	["Faces", [
		"😀",
		"😄",
		"😁",
		"😂",
		"🤣",
		"😊",
		"🙂",
		"😉",
		"😍",
		"😘",
		"😎",
		"🤔",
		"😐",
		"🙄",
		"😅",
		"😬",
		"😴",
		"😮",
		"😢",
		"😭",
		"😡",
		"🤯",
		"🥳",
		"🤗"
	]],
	["Hands", [
		"👍",
		"👎",
		"👌",
		"🙏",
		"👏",
		"🙌",
		"💪",
		"👋",
		"🤝",
		"✌️",
		"🤞",
		"👀"
	]],
	["Signs", [
		"❤️",
		"🔥",
		"🎉",
		"✨",
		"⭐",
		"✅",
		"❌",
		"❗",
		"❓",
		"💡",
		"⏰",
		"📌",
		"🚀",
		"💯",
		"☕",
		"🍕"
	]]
];
/** A small emoji menu for the message box. The emoji goes in where the cursor is. */
function EmojiMenu({ onPick }) {
	const [open, setOpen] = d(false);
	const box = T(null);
	A(() => {
		if (!open) return;
		const away = (e) => !box.current?.contains(e.target) && setOpen(false);
		const key = (e) => e.key === "Escape" && setOpen(false);
		document.addEventListener("pointerdown", away, true);
		document.addEventListener("keydown", key);
		return () => {
			document.removeEventListener("pointerdown", away, true);
			document.removeEventListener("keydown", key);
		};
	}, [open]);
	return /* @__PURE__ */ a("span", {
		class: "emoji-wrap",
		ref: box,
		children: [/* @__PURE__ */ a("button", {
			class: "icon",
			title: "Emoji",
			"aria-label": "Emoji",
			"aria-expanded": open,
			onClick: () => setOpen(!open),
			children: "😊"
		}), open && /* @__PURE__ */ a("div", {
			class: "emoji-menu",
			role: "dialog",
			"aria-label": "Emoji",
			children: EMOJI.map(([name, list]) => /* @__PURE__ */ a("div", { children: [/* @__PURE__ */ a("div", {
				class: "menu-head",
				children: name
			}), /* @__PURE__ */ a("div", {
				class: "emoji-grid",
				children: list.map((e) => /* @__PURE__ */ a("button", {
					"aria-label": e,
					onClick: () => onPick(e),
					children: e
				}, e))
			})] }, name))
		})]
	});
}
/** Speech to text through Claude's dictation, where this view offers it. */
function Attach({ conv }) {
	const input = T(null);
	return /* @__PURE__ */ a($, { children: [/* @__PURE__ */ a("button", {
		class: "icon",
		title: "Share a file",
		"aria-label": "Share a file",
		onClick: () => input.current?.click(),
		children: "📎"
	}), /* @__PURE__ */ a("input", {
		ref: input,
		type: "file",
		multiple: true,
		hidden: true,
		onChange: (e) => {
			const el = e.target;
			for (const f of Array.from(el.files ?? [])) sendFile(conv, f);
			el.value = "";
		}
	})] });
}
function Uploads({ conv }) {
	const list = Object.values(uploads.value).filter((u) => u.conv === conv);
	if (list.length === 0) return null;
	return /* @__PURE__ */ a("ul", {
		class: "uploads",
		children: list.map((u) => /* @__PURE__ */ a("li", { children: [
			/* @__PURE__ */ a("span", {
				class: "grow",
				children: [
					"📎 ",
					u.name,
					" · ",
					fmtSize(u.size)
				]
			}),
			u.err ? /* @__PURE__ */ a("span", {
				class: "error small",
				children: u.err
			}) : u.waiting ? /* @__PURE__ */ a("span", {
				class: "muted small",
				children: "Waiting for the owner's app…"
			}) : /* @__PURE__ */ a("progress", {
				max: u.size || 1,
				value: u.done
			}),
			(u.err || u.done < u.size) && /* @__PURE__ */ a("button", {
				class: "icon",
				"aria-label": "Cancel",
				onClick: () => dismissUpload(u.id),
				children: "×"
			})
		] }, u.id))
	});
}
function Attachment({ f }) {
	const [src, setSrc] = d(null);
	const [msg, setMsg] = d("");
	const [busy, setBusy] = d(false);
	const preview = isPreviewable(f);
	A(() => {
		if (!preview) return;
		let url = null;
		let live = true;
		loadFile(f).then((b) => {
			if (!live) return;
			url = URL.createObjectURL(b);
			setSrc(url);
		}, () => live && setMsg(f.asset ? "Couldn't load the picture: Claude didn't serve it to you (it may keep its file storage for the owner's organization)." : "Couldn't load the picture."));
		return () => {
			live = false;
			if (url) URL.revokeObjectURL(url);
		};
	}, [f.id]);
	const save = async () => {
		setBusy(true);
		setMsg("");
		try {
			setMsg(await download(f));
		} catch {
			setMsg(f.asset ? "Couldn't load the file: Claude didn't serve it to you (it may keep its file storage for the owner's organization). Ask an admin to check Admin, Files." : "Couldn't load the file.");
		}
		setBusy(false);
	};
	if (preview && src) return /* @__PURE__ */ a("div", {
		class: "attach",
		children: [
			/* @__PURE__ */ a("button", {
				class: "file-open",
				title: "Open bigger",
				"aria-label": `Open ${f.name} bigger`,
				onClick: () => openPicture(f),
				children: /* @__PURE__ */ a("img", {
					class: "file-img",
					src,
					alt: f.name
				})
			}),
			/* @__PURE__ */ a("div", {
				class: "pic-line",
				children: [
					/* @__PURE__ */ a("span", {
						class: "file-name",
						title: f.name,
						children: f.name
					}),
					/* @__PURE__ */ a("span", { children: [
						"· ",
						fmtSize(f.size),
						" ·"
					] }),
					/* @__PURE__ */ a("button", {
						class: "pic-dl",
						onClick: save,
						disabled: busy,
						children: busy ? "Loading…" : "Download"
					})
				]
			}),
			msg && /* @__PURE__ */ a("span", {
				class: "error small",
				children: msg
			})
		]
	});
	return /* @__PURE__ */ a("div", {
		class: "attach",
		children: [/* @__PURE__ */ a("div", {
			class: "file-row",
			children: [
				/* @__PURE__ */ a("span", {
					class: "file-name",
					title: f.name,
					children: ["📄 ", f.name]
				}),
				/* @__PURE__ */ a("span", {
					class: "muted small",
					children: fmtSize(f.size)
				}),
				/* @__PURE__ */ a("button", {
					onClick: save,
					disabled: busy,
					children: busy ? "Loading…" : "Download"
				})
			]
		}), msg && /* @__PURE__ */ a("span", {
			class: "error small",
			children: msg
		})]
	});
}
function Dictate({ onText }) {
	const d$2 = dictation();
	const [state, setState] = d("idle");
	const [partial, setPartial] = d("");
	const [off, setOff] = d(false);
	const cb = T(onText);
	cb.current = onText;
	A(() => {
		if (!d$2) return;
		const u1 = d$2.onPartial((e) => setPartial(e.text));
		const u2 = d$2.onFinal((e) => {
			setPartial("");
			if (e.text.trim()) cb.current(e.text.trim());
		});
		const u3 = d$2.onState((e) => {
			setState(e.state);
			if (e.state === "idle") setPartial("");
			if (e.reason === "not_granted") setOff(true);
		});
		return () => {
			u1();
			u2();
			u3();
		};
	}, [d$2]);
	if (!d$2 || off) return null;
	const listening = state !== "idle";
	return /* @__PURE__ */ a($, { children: [partial && /* @__PURE__ */ a("span", {
		class: "partial muted small",
		children: partial
	}), /* @__PURE__ */ a("button", {
		class: `mic ${listening ? "on" : ""}`,
		"aria-pressed": listening,
		title: listening ? "Stop dictation" : "Dictate",
		"aria-label": listening ? "Stop dictation" : "Dictate",
		onClick: () => {
			if (listening) d$2.stop().catch(() => {});
			else d$2.start().catch((e) => {
				if (e?.code === "not_granted") setOff(true);
			});
		},
		children: listening ? "■" : "🎤"
	})] });
}
function Members({ conv, onClose, startDeleting }) {
	const uid = me.value.uid;
	const [picked, setPicked] = d([]);
	const candidates = Object.keys(people.value).filter((u) => !conv.members.includes(u));
	const [deleting, setDeleting] = d(!!startDeleting);
	const [typed, setTyped] = d("");
	if (deleting) return /* @__PURE__ */ a(Dialog, {
		title: `Delete ${conv.name}?`,
		onClose,
		children: [
			/* @__PURE__ */ a("p", { children: [
				"This deletes the group ",
				/* @__PURE__ */ a("strong", { children: conv.name }),
				" for everyone in it, with all its messages and the files shared there. It can't be undone."
			] }),
			myRole.value === "admin" && /* @__PURE__ */ a("p", {
				class: "muted small",
				children: "To keep a copy, close this and use Admin, Export first."
			}),
			/* @__PURE__ */ a("label", {
				class: "label",
				children: ["Type the group's name to confirm", /* @__PURE__ */ a("input", {
					value: typed,
					onInput: (e) => setTyped(e.target.value),
					placeholder: conv.name,
					ref: (el) => void (el && document.activeElement !== el && el.focus())
				})]
			}),
			/* @__PURE__ */ a("div", {
				class: "dialog-actions",
				children: [
					/* @__PURE__ */ a("button", {
						onClick: () => startDeleting ? onClose() : setDeleting(false),
						children: "Cancel"
					}),
					/* @__PURE__ */ a("span", { class: "grow" }),
					/* @__PURE__ */ a("button", {
						class: "danger",
						disabled: typed.trim() !== conv.name.trim(),
						onClick: () => {
							deleteGroup(conv.id);
							if (current.value === conv.id) openConv(null);
							onClose();
						},
						children: "Delete group and everything in it"
					})
				]
			})
		]
	});
	return /* @__PURE__ */ a(Dialog, {
		title: `Members of ${conv.name}`,
		onClose,
		children: [
			/* @__PURE__ */ a("ul", {
				class: "side-list",
				children: [conv.members.map((u) => /* @__PURE__ */ a("li", {
					class: "member-row",
					children: [
						/* @__PURE__ */ a(StatusDot, { uid: u }),
						/* @__PURE__ */ a("span", {
							class: "grow",
							children: [nameOf(u), u === uid ? " (you)" : ""]
						}),
						names.value[u]?.guest && /* @__PURE__ */ a("span", {
							class: "tag",
							children: "guest"
						}),
						u !== uid && canRemove(conv.id) && /* @__PURE__ */ a("button", {
							class: "link small",
							title: "Takes them out of this group. New messages get a new key they don't have.",
							onClick: () => removeMember(conv.id, u),
							children: "Remove"
						})
					]
				}, u)), conv.claude && /* @__PURE__ */ a("li", {
					class: "member-row",
					children: [
						/* @__PURE__ */ a("span", {
							class: "ai-dot",
							"aria-hidden": "true",
							children: "✨"
						}),
						/* @__PURE__ */ a("span", {
							class: "grow",
							children: "@Claude"
						}),
						/* @__PURE__ */ a("span", {
							class: "muted small",
							children: "answers only when asked"
						}),
						myRole.value !== "reader" && /* @__PURE__ */ a("button", {
							class: "link small",
							onClick: () => setClaude(conv.id, false),
							children: "Remove"
						})
					]
				})]
			}),
			!conv.claude && canAsk() && myRole.value !== "reader" && /* @__PURE__ */ a("p", {
				class: "small",
				children: [
					/* @__PURE__ */ a("button", {
						class: "link",
						onClick: () => setClaude(conv.id, true),
						children: "✨ Add Claude to this group"
					}),
					" ",
					/* @__PURE__ */ a("span", {
						class: "muted",
						children: "It stays quiet until someone asks it, and uses the asker's Claude usage."
					})
				]
			}),
			candidates.length > 0 && /* @__PURE__ */ a($, { children: [/* @__PURE__ */ a("p", {
				class: "label",
				children: "Add people"
			}), /* @__PURE__ */ a(PeoplePicker, {
				people: candidates,
				picked,
				setPicked
			})] }),
			/* @__PURE__ */ a("div", {
				class: "dialog-actions",
				children: [
					/* @__PURE__ */ a("button", {
						class: "warn",
						onClick: () => {
							leave(conv.id);
							openConv(null);
							onClose();
						},
						children: "Leave group"
					}),
					canDeleteGroup(conv) && /* @__PURE__ */ a("button", {
						class: "warn",
						onClick: () => setDeleting(true),
						children: "Delete group…"
					}),
					/* @__PURE__ */ a("span", { class: "grow" }),
					/* @__PURE__ */ a("button", {
						class: "primary",
						disabled: picked.length === 0,
						onClick: () => {
							addMembers(conv.id, picked);
							setPicked([]);
							onClose();
						},
						children: "Add"
					})
				]
			})
		]
	});
}
export { boot as n, App as t };
