import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { signal } from "@preact/signals";
import { boot } from "../platform/boot";
import type { Conv } from "./model";
import { CARD_KINDS, MAX_DEVICES, MAX_TEXT, REACTIONS, ROLES, type CardKind, type LinkCard, type Role } from "./model";
import { classifyLink, findLinks } from "../domain/links";
import { fold, isEmpty, matches, parseQuery } from "./search";
import { Markdown, mentionName } from "./markdown";
import { activeQuery, fromTokens, toTokens, type Who } from "./mentions";
import * as S from "./store";
import { CALL_URL, answerRing, callClicked, popCall, endCall, endLink, inCall, callEvent, callLine, callLinked, joinLink, callsIn, callTarget, personCallClicked, ringing, stopRinging } from "./call";
import { clearCustomRingtone, customName, msgSound, playChime, previewRingtone, ringChoice, setCustomRingtone, setMsgSound, setRingChoice, soundBlocked } from "./ringtone";
import { Phone } from "./Phone";
import { Viewer, openPicture } from "./Viewer";
import { STATUS_LABEL, myStatus, setStatusChoice, statusChoice, statusOf, type StatusChoice } from "./status";
import { addContact, contacts, removeContact } from "./contacts";
import { CALENDAR, MAIL, actionOpen, addEvent, addresses, describe, hasConnectors, inputOf, listConnectors, plain, prefill, runTool, sendMail, startAction, type Field, type Outcome, type RunOutcome, type ServerInfo } from "./connectors";
import { MODES, type NotifyMode } from "./notify";
import { AdminPanel } from "./AdminPanel";
import { missingKeys } from "./e2e";
import { speakable, ASK_RECENT, callsClaude } from "./ask";
import * as F from "./files";

mentionName.of = S.nameOf;
mentionName.isMe = (u) => u === S.me.value?.uid;
import type { FileRef } from "./model";

/** This Messenger's own address in Claude. A page cannot ask the platform for it, so it is written into the
 *  page's `cm-config` tag when the copy is set up (see kit/SETUP.md). Empty until then. */
export const ARTIFACT_URL = (() => {
  try {
    const c = JSON.parse(document.getElementById("cm-config")?.textContent ?? "{}") as { url?: unknown };
    return typeof c.url === "string" && /^https:\/\/claude\.ai\/artifact\/[A-Za-z0-9_-]{6,64}$/.test(c.url) ? c.url : "";
  } catch {
    return "";
  }
})();
/** A page on the call site that forwards to the artifact. Inside the Claude app a direct link to the
 *  artifact only reloads it; this one is an ordinary web link, so it opens in the browser. */
const SHARE_PAGE = ARTIFACT_URL && CALL_URL ? `${new URL("share.html", CALL_URL).href}#${ARTIFACT_URL.split("/").pop()}` : ARTIFACT_URL;

export function App() {
  useEffect(() => {
    const t = setTimeout(() => S.ready.value === "loading" && (S.ready.value = "slow"), 10000);
    boot().then(({ platform }) => {
      clearTimeout(t);
      if (!platform) {
        S.ready.value = "no-runtime";
        return;
      }
      void S.start(platform);
    });
    return () => clearTimeout(t);
  }, []);

  // Read state follows focus.
  useEffect(() => {
    const f = () => S.current.value && !document.hidden && S.markRead(S.current.value);
    window.addEventListener("focus", f);
    document.addEventListener("visibilitychange", f);
    return () => {
      window.removeEventListener("focus", f);
      document.removeEventListener("visibilitychange", f);
    };
  }, []);

  useEffect(() => {
    S.updateTray();
    const n = S.badgeUnread.value;
    document.title = n > 0 ? `(${n}) RoomTalk` : "RoomTalk";
  }, [S.badgeUnread.value]);

  const r = S.ready.value;
  if (r !== "ok")
    return (
      <div class="center">
        <h1>RoomTalk</h1>
        <p class="muted">
          {r === "loading" && "Connecting…"}
          {r === "slow" && "Still connecting. If this doesn't change, reload the page."}
          {r === "no-runtime" && "Open this inside Claude to use it."}
          {r === "no-identity" && "Sign in to Claude to chat. Ask the person who shared this link to give you access."}
        </p>
      </div>
    );

  const cur = S.current.value ? S.convs.value[S.current.value] : undefined;
  const searching = S.searchQ.value.trim() !== "";
  return (
    <div class={`app ${cur || searching ? "has-conv" : ""}`}>
      <Sidebar />
      {searching ? <SearchView /> : cur ? <ConvView conv={cur} key={cur.id} /> : <Welcome />}
      <Toast />
      <Ring />
      <Viewer />
      {actionOpen.value?.kind === "any" && <ConnectorDialog key={`any${actionOpen.value.conv}${actionOpen.value.title}`} />}
      {actionOpen.value && actionOpen.value.kind !== "any" && <ActionDialog key={`${actionOpen.value.kind}${actionOpen.value.conv}${actionOpen.value.title}`} />}
    </div>
  );
}

// ---- sidebar ---------------------------------------------------------------

function Avatar({ uid, size = 28 }: { uid: string | null; size?: number }) {
  const n = S.names.value[uid ?? ""];
  const label = (n?.name || S.nameOf(uid) || "?").trim().slice(0, 1).toUpperCase();
  const pic = S.picOf(uid);
  const [broken, setBroken] = useState("");
  const style = { width: `${size}px`, height: `${size}px`, background: n?.color || "var(--avatar)", fontSize: `${Math.max(10, Math.round(size * 0.42))}px` };
  if (pic && broken !== pic)
    return (
      <span class="avatar" style={style} aria-hidden="true">
        <img src={pic} alt="" width={size} height={size} draggable={false} onError={() => setBroken(pic)} />
      </span>
    );
  return (
    <span class="avatar" style={style} aria-hidden="true">
      {label}
    </span>
  );
}

function online(uid: string): boolean {
  return statusOf(uid) !== "offline";
}

/** A person's status as a coloured dot. */
function StatusDot({ uid }: { uid: string }) {
  const st = statusOf(uid);
  return <span class={`dot st-${st}`} role="img" aria-label={STATUS_LABEL[st]} title={STATUS_LABEL[st]} />;
}

function Sidebar() {
  const [dialog, setDialog] = useState<null | "group" | "dm" | "invite" | "notify" | "admin" | "picture">(null);
  const reader = S.myRole.value === "reader";
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  // Paste or drop a claude.ai link anywhere outside a text box to share it.
  useEffect(() => {
    const typing = (el: EventTarget | null) => el instanceof HTMLElement && !!el.closest("input, textarea, select, [contenteditable]");
    const onPaste = (e: ClipboardEvent) => {
      if (typing(e.target) || reader) return;
      const url = findLinks(e.clipboardData?.getData("text") ?? "")[0];
      if (url && classifyLink(url)) {
        e.preventDefault();
        setShareUrl(url);
      }
    };
    const onDragOver = (e: DragEvent) => {
      if (!typing(e.target) && e.dataTransfer?.types.includes("text/uri-list")) e.preventDefault();
    };
    const onDrop = (e: DragEvent) => {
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
  const uid = S.me.value!.uid;
  const everyone = useMemo(() => {
    const ids = new Set([...Object.keys(S.people.value), ...S.peers.value.map((p) => p.uid).filter((x): x is string => !!x)]);
    ids.delete(uid);
    return [...ids].sort((a, b) => Number(online(b)) - Number(online(a)) || S.nameOf(a).localeCompare(S.nameOf(b)));
  }, [S.people.value, S.peers.value, S.names.value]);

  const find = nameFilter(S.searchQ.value);
  const groups = S.myConvs.value.filter((c) => c.kind === "group" && c.id !== S.claudeChat.value?.id && nameHas(S.convTitle(c), find));
  const dms = S.myConvs.value.filter((c) => c.kind === "dm" && nameHas(S.convTitle(c), find));

  return (
    <aside class="side" aria-label="Conversations">
      <header class="side-head">
        <div class="brand">
          <span class="brand-mark" aria-hidden="true">
            ◆
          </span>
          RoomTalk
          <span class="version" title="This page's version of RoomTalk">v{S.APP_VERSION}</span>
        </div>
        {S.newerVersion.value > 0 && (
          <p class="update-note" role="status">
            Version {S.newerVersion.value} is out. Reload this browser tab (F5) to get it; calls and other new features may not work until then.
          </p>
        )}
        <div class="me">
          <Avatar uid={uid} size={24} />
          <span class="grow">{S.nameOf(uid)}</span>
          <PersonMenu u={uid} />
          <MyStatus />
        </div>
      </header>

      <div class="search-box">
        <input
          type="search"
          placeholder="Search chats, people and messages"
          aria-label="Search chats, people and messages"
          value={S.searchQ.value}
          onInput={(e) => (S.searchQ.value = (e.target as HTMLInputElement).value)}
          onKeyDown={(e) => e.key === "Escape" && (S.searchQ.value = "")}
        />
      </div>

      <SystemBar />

      <div class="side-actions">
        {!reader && (
          <button class="primary" onClick={() => setDialog("group")}>
            New group
          </button>
        )}
        {!reader && <button onClick={() => setDialog("dm")}>New message</button>}
        {!reader && <button onClick={() => setShareUrl("")}>Share a Claude link</button>}
      </div>

      <nav class="side-lists">
        <ConvList fold="groups" title="Groups" items={groups} empty={find ? "No group by that name." : "No groups yet."} find={find} />
        <ConvList fold="dms" title="Direct messages" items={dms} empty={find ? "No direct message by that name." : "No direct messages yet."} find={find} />
        <PeopleLists everyone={find ? everyone.filter((u) => nameHas(S.nameOf(u), find)) : everyone} reader={reader} find={find} onInvite={() => setDialog("invite")} />
      </nav>

      <footer class="side-foot">
        <SettingsMenu onPick={setDialog} />
      </footer>

      {dialog === "group" && <NewGroup people={everyone} onClose={() => setDialog(null)} />}
      {dialog === "dm" && <NewDm people={everyone} onClose={() => setDialog(null)} />}
      {dialog === "invite" && <Invite onClose={() => setDialog(null)} />}
      {dialog === "notify" && <NotifySettings onClose={() => setDialog(null)} />}
      {dialog === "picture" && <PictureSettings onClose={() => setDialog(null)} />}
      {shareUrl !== null && <ShareLink start={shareUrl} onClose={() => setShareUrl(null)} />}
      {dialog === "admin" && (
        <Dialog title="Admin" onClose={() => setDialog(null)}>
          <AdminPanel />
        </Dialog>
      )}
    </aside>
  );
}

/** Your own status: what it is now, and Online (automatic) / Away / Busy. */
function MyStatus() {
  const st = myStatus.value;
  return (
    <label class={`my-status st-text st-${st}`} title="Your status">
      <span class={`dot st-${st}`} aria-hidden="true" />
      <select
        aria-label="Your status"
        value={statusChoice.value}
        onChange={(e) => setStatusChoice((e.target as HTMLSelectElement).value as StatusChoice)}
      >
        <option value="auto">Online</option>
        <option value="away">Away</option>
        <option value="busy">Busy</option>
      </select>
    </label>
  );
}

/** One person in the sidebar: status, name, and their buttons. */
function PersonRow({ u, reader, children }: { u: string; reader: boolean; children?: preact.ComponentChildren }) {
  return (
    <li class="side-row">
      <button class="side-item" disabled={reader && !S.convs.value[S.dmIdWith(u)]} onClick={() => S.openConv(S.openDm(u))}>
        <StatusDot uid={u} />
        <span class="grow">{S.nameOf(u)}</span>
        {S.roleOf(u) !== "member" && <span class="tag">{roleLabel(S.roleOf(u))}</span>}
        {S.names.value[u]?.guest && <span class="tag">guest</span>}
      </button>
      {children}
    </li>
  );
}

/** @Claude, always the first contact: opens your own chat with Claude. */
function ClaudeRow() {
  const c = S.claudeChat.value;
  const n = c ? S.unreadOf(c.id) : 0;
  return (
    <ul class="side-list">
      <li class="side-row">
        <button
          class={`side-item ${c && S.current.value === c.id ? "active" : ""} ${n ? "unread" : ""}`}
          title="Your own chat with Claude. To bring Claude into another chat, use Add Claude there, or type @Claude."
          onClick={() => S.openConv(S.openClaudeChat())}
        >
          <span class="ai-dot" aria-hidden="true">✨</span>
          <span class="grow">@Claude</span>
          {n > 0 && <span class="badge">{n}</span>}
        </button>
      </li>
    </ul>
  );
}

/** Contacts (people you chat with, and people you added), then everyone else who has the page. */
function PeopleLists({ everyone, reader, find, onInvite }: { everyone: string[]; reader: boolean; find: string; onInvite: () => void }) {
  const [showRest, setShowRest] = useState(false);
  const mine = contacts.value;
  const list = everyone.filter((u) => mine.has(u));
  const rest = everyone.filter((u) => !mine.has(u));
  return (
    <>
      <Fold
        id="contacts"
        title="Contacts"
        count={list.length}
        unread={0}
        open={!!find}
        extra={
          <button class="side-invite" title="Invite people to this RoomTalk" onClick={onInvite}>
            Invite
          </button>
        }
      >
        {S.canAsk() && !reader && <ClaudeRow />}
        {list.length === 0 ? (
          <p class="side-empty">{find ? "No contact by that name." : everyone.length ? "People you chat with show here. Add others from the list below." : "Nobody else yet. Use Invite to add people."}</p>
        ) : (
          <ul class="side-list">
            {list.map((u) => (
              <PersonRow key={u} u={u} reader={reader}>
                {CALL_URL && !reader && <PersonCall uid={u} />}
                <PersonMenu u={u} />
              </PersonRow>
            ))}
          </ul>
        )}
      </Fold>
      {rest.length > 0 && (
        <section>
          <h2 class="side-title">
            <button class="link side-toggle" aria-expanded={showRest} onClick={() => setShowRest(!showRest)}>
              {showRest ? "▾" : "▸"} Everyone else ({rest.length})
            </button>
          </h2>
          {(showRest || !!find) && (
            <ul class="side-list">
              {rest.map((u) => (
                <PersonRow key={u} u={u} reader={reader}>
                  <PersonMenu u={u} />
                </PersonRow>
              ))}
            </ul>
          )}
        </section>
      )}
    </>
  );
}

/** Use any of your connectors that this page may call: pick one, fill in its form, run it. */
function ConnectorDialog() {
  const a = actionOpen.value!;
  const close = () => (actionOpen.value = null);
  const [servers, setServers] = useState<ServerInfo[] | null>(null);
  const [listErr, setListErr] = useState("");
  const [server, setServer] = useState("");
  const [tool, setTool] = useState("");
  const [fields, setFields] = useState<Field[] | null | undefined>(undefined);
  const [values, setValues] = useState<Record<string, string | boolean>>({});
  const [raw, setRaw] = useState("{}");
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const [out, setOut] = useState<RunOutcome | null>(null);
  const [bad, setBad] = useState("");
  useEffect(() => {
    void listConnectors().then((r) => (r.ok ? setServers(r.servers) : setListErr(r.text)));
  }, []);
  const info = servers?.find((s) => s.server === server);
  const t = info?.tools.find((x) => x.name === tool);
  // Before you allow a connector, its tools list without hints; guess from the name until then.
  const readOnly = t?.annotations ? !!t.annotations.readOnlyHint : /^(get|list|search|read|suggest|describe|find|query)_/.test(tool);
  const destructive = (t?.annotations?.destructiveHint ?? false) || /delete|trash|remove|spam|cancel|clear/.test(tool);
  const pick = (name: string) => {
    setTool(name);
    setFields(undefined);
    setOut(null);
    setSure(false);
    setBad("");
    if (!name) return;
    void describe(server, name).then((f) => {
      setFields(f);
      setValues(f ? prefill(f, a.text) : {});
      setRaw(a.text ? JSON.stringify({ text: plain(a.text) }, null, 2) : "{}");
    });
  };
  const run = async () => {
    let input: unknown;
    if (fields) {
      const r = inputOf(fields, values);
      if ("bad" in r) return setBad(r.bad);
      input = r.input;
    } else {
      try {
        input = JSON.parse(raw || "{}");
      } catch {
        return setBad("The input must be JSON, like {\"key\": \"value\"}.");
      }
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
  const setV = (k: string, v: string | boolean) => setValues({ ...values, [k]: v });
  const encrypted = S.encrypts(a.conv) && !!a.text;
  return (
    <Dialog title="Use a connector" onClose={close}>
      {listErr && <p class="error small">{listErr}</p>}
      {!servers && !listErr && <p class="muted">Looking up your connectors…</p>}
      {servers && servers.length === 0 && (
        <p class="muted">None of the connectors this page can use are connected to your Claude account. Add them in claude.ai Settings → Connectors.</p>
      )}
      {servers && servers.length > 0 && (
        <div class="row wrap">
          <label class="field">
            <span>Connector</span>
            <select
              value={server}
              onChange={(e) => {
                setServer((e.target as HTMLSelectElement).value);
                setTool("");
                setFields(undefined);
                setOut(null);
              }}
            >
              <option value="">Pick one…</option>
              {servers.map((s) => (
                <option key={s.server} value={s.server}>
                  {s.server}
                  {s.authStatus === "needs_reauth" ? " (sign in again)" : ""}
                </option>
              ))}
            </select>
          </label>
          {info && (
            <label class="field">
              <span>Action</span>
              <select value={tool} onChange={(e) => pick((e.target as HTMLSelectElement).value)}>
                <option value="">Pick one…</option>
                {info.tools.map((x) => (
                  <option key={x.name} value={x.name}>
                    {x.name.replace(/_/g, " ")}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}
      {info?.authStatus === "needs_reauth" && <p class="error small">{server} needs you to sign in again. Reconnect it in claude.ai Settings → Connectors.</p>}
      {t?.description && <p class="muted small">{t.description.slice(0, 400)}</p>}
      {tool && fields === undefined && <p class="muted small">Reading what this action needs…</p>}
      {tool && fields === null && (
        <label class="field">
          <span>Input (JSON; this action didn't say what it takes)</span>
          <textarea rows={6} value={raw} onInput={(e) => setRaw((e.target as HTMLTextAreaElement).value)} />
        </label>
      )}
      {tool &&
        fields &&
        fields.map((f) =>
          f.type === "bool" ? (
            <label class="check" key={f.name} title={f.help}>
              <input type="checkbox" checked={values[f.name] === true} onChange={(e) => setV(f.name, (e.target as HTMLInputElement).checked)} />
              {f.label}
            </label>
          ) : (
            <label class="field" key={f.name}>
              <span>
                {f.label}
                {f.required ? " *" : ""}
                {f.type === "list" ? " (separate with commas)" : f.type === "json" ? " (JSON)" : ""}
              </span>
              {f.type === "choice" ? (
                <select value={String(values[f.name] ?? "")} onChange={(e) => setV(f.name, (e.target as HTMLSelectElement).value)}>
                  <option value="">{f.required ? "Pick one…" : "(none)"}</option>
                  {f.choices.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              ) : f.type === "long" || f.type === "json" ? (
                <textarea rows={f.type === "long" ? 5 : 3} value={String(values[f.name] ?? "")} onInput={(e) => setV(f.name, (e.target as HTMLTextAreaElement).value)} />
              ) : (
                <input
                  type="text"
                  inputMode={f.type === "number" ? "decimal" : undefined}
                  value={String(values[f.name] ?? "")}
                  onInput={(e) => setV(f.name, (e.target as HTMLInputElement).value)}
                />
              )}
              {f.help && <small class="muted">{f.help}</small>}
            </label>
          ),
        )}
      {encrypted && tool && <p class="muted small">🔓 Text from this chat leaves its encryption: it goes to {server} through your connector.</p>}
      {tool && fields !== undefined && (
        <p class="muted small">
          {readOnly ? `Reads from your ${server}; changes nothing.` : `This can change things in your ${server}. It runs as you, once, when you press the button.`}
        </p>
      )}
      {bad && <p class="error small">{bad}</p>}
      {sure && <p class="error small">This can delete or overwrite something in your {server}. Press again to go ahead.</p>}
      {out && !out.ok && <p class="error small">{out.text}</p>}
      {out && out.ok && (
        <>
          {out.links.map((l) => (
            <p key={l} class="small">
              <a href={l} target="_blank" rel="noopener noreferrer">
                {l.length > 70 ? l.slice(0, 70) + "…" : l}
              </a>
            </p>
          ))}
          <pre class="tool-out">{out.text}</pre>
        </>
      )}
      <div class="dialog-actions">
        <button onClick={close}>Close</button>
        {tool && fields !== undefined && (
          <button class="primary" disabled={busy || info?.authStatus === "needs_reauth"} onClick={() => void run()}>
            {busy ? "Working…" : sure ? "Yes, do it" : readOnly ? "Run" : "Run it"}
          </button>
        )}
      </div>
    </Dialog>
  );
}

/** Add an event to your calendar, or send an email, through your own connectors. */
function ActionDialog() {
  const a = actionOpen.value!;
  const close = () => (actionOpen.value = null);
  const conv = S.convs.value[a.conv];
  const where = conv ? (conv.kind === "group" ? `# ${conv.name}` : S.convTitle(conv)) : "RoomTalk";
  const body0 = a.text ? `${plain(a.text)}\n\n(from ${where} in RoomTalk)` : "";
  const tomorrow = new Date(Date.now() + 86400000);
  const p2 = (n: number) => String(n).padStart(2, "0");
  const [summary, setSummary] = useState(a.title);
  const [date, setDate] = useState(`${tomorrow.getFullYear()}-${p2(tomorrow.getMonth() + 1)}-${p2(tomorrow.getDate())}`);
  const [start, setStart] = useState("10:00");
  const [minutes, setMinutes] = useState(30);
  const [allDay, setAllDay] = useState(false);
  const [location, setLocation] = useState("");
  const [guests, setGuests] = useState("");
  const [meet, setMeet] = useState(false);
  const [to, setTo] = useState("");
  const [cc, setCc] = useState("");
  const [body, setBody] = useState(body0);
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState<Outcome | null>(null);
  const [sentAs, setSentAs] = useState<"event" | "sent" | "draft">("event");
  const val = (f: (v: string) => void) => (e: Event) => f((e.target as HTMLInputElement).value);
  const encrypted = !!conv && S.encrypts(a.conv) && !!a.text;
  const g = addresses(guests);
  const t = addresses(to);
  const c = addresses(cc);
  const event = a.kind === "event";
  const run = async (kind: "event" | "sent" | "draft", f: () => Promise<Outcome>) => {
    setBusy(true);
    setOut(null);
    setSentAs(kind);
    const r = await f();
    setBusy(false);
    setOut(r);
  };
  const bad = event ? g.bad : [...t.bad, ...c.bad];
  const ready = event ? !!summary.trim() && !!date && (allDay || !!start) && !g.bad.length : t.ok.length > 0 && !bad.length;
  if (out && out.ok)
    return (
      <Dialog title={event ? `Add to ${CALENDAR}` : `Email from ${MAIL}`} onClose={close}>
        <p>{sentAs === "event" ? "Added to your calendar." : sentAs === "draft" ? "Saved in your Gmail drafts." : "Sent."}</p>
        {out.url && (
          <p>
            <a href={out.url} target="_blank" rel="noopener noreferrer">
              Open it in {event ? CALENDAR : MAIL}
            </a>
          </p>
        )}
        <div class="dialog-actions">
          <button class="primary" onClick={close}>
            Close
          </button>
        </div>
      </Dialog>
    );
  return (
    <Dialog title={event ? `Add to ${CALENDAR}` : `Email from ${MAIL}`} onClose={close}>
      {event ? (
        <>
          <label class="field">
            <span>Title</span>
            <input type="text" maxLength={300} value={summary} onInput={val(setSummary)} autoFocus />
          </label>
          <div class="row wrap">
            <label class="field">
              <span>Date</span>
              <input type="date" value={date} onInput={val(setDate)} />
            </label>
            {!allDay && (
              <>
                <label class="field">
                  <span>Start</span>
                  <input type="time" value={start} onInput={val(setStart)} />
                </label>
                <label class="field">
                  <span>Length</span>
                  <select value={String(minutes)} onChange={(e) => setMinutes(Number((e.target as HTMLSelectElement).value))}>
                    {[15, 30, 45, 60, 90, 120, 180, 240].map((m) => (
                      <option key={m} value={String(m)}>
                        {m < 60 ? `${m} min` : `${m / 60} h`}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            )}
          </div>
          <label class="check">
            <input type="checkbox" checked={allDay} onChange={(e) => setAllDay((e.target as HTMLInputElement).checked)} />
            All day
          </label>
          <label class="field">
            <span>Where (optional)</span>
            <input type="text" maxLength={300} value={location} onInput={val(setLocation)} />
          </label>
          <label class="field">
            <span>Invite by email (optional, separate with commas)</span>
            <input type="text" value={guests} onInput={val(setGuests)} placeholder="name@example.com" />
          </label>
          <label class="check">
            <input type="checkbox" checked={meet} onChange={(e) => setMeet((e.target as HTMLInputElement).checked)} />
            Add a Google Meet link
          </label>
          <label class="field">
            <span>Notes</span>
            <textarea rows={4} value={body} onInput={val(setBody)} />
          </label>
        </>
      ) : (
        <>
          <label class="field">
            <span>To (separate with commas)</span>
            <input type="text" value={to} onInput={val(setTo)} placeholder="name@example.com" autoFocus />
          </label>
          <label class="field">
            <span>Cc (optional)</span>
            <input type="text" value={cc} onInput={val(setCc)} />
          </label>
          <label class="field">
            <span>Subject</span>
            <input type="text" maxLength={300} value={summary} onInput={val(setSummary)} />
          </label>
          <label class="field">
            <span>Message</span>
            <textarea rows={7} value={body} onInput={val(setBody)} />
          </label>
        </>
      )}
      {bad.length > 0 && <p class="error small">Not an email address: {bad.slice(0, 3).join(", ")}</p>}
      {encrypted && <p class="muted small">🔓 This text leaves this chat&apos;s encryption: it goes to Google through your connector.</p>}
      <p class="muted small">
        {event
          ? g.ok.length
            ? `Creates the event in your own calendar and invites ${g.ok.length} ${g.ok.length === 1 ? "person" : "people"}; Google emails them.`
            : "Creates the event in your own calendar. Nobody else is told."
          : `Sends from your own Gmail${t.ok.length ? ` to ${t.ok.join(", ")}` : ""}. Messenger doesn't keep the addresses.`}
      </p>
      {out && !out.ok && <p class="error small">{out.text}</p>}
      <div class="dialog-actions">
        <button onClick={close}>Cancel</button>
        {event ? (
          <button
            class="primary"
            disabled={!ready || busy}
            onClick={() => void run("event", () => addEvent({ summary, date, start, minutes, allDay, description: body, location, guests: g.ok, meet }))}
          >
            {busy ? "Adding…" : "Add to calendar"}
          </button>
        ) : (
          <>
            <button disabled={!ready || busy} onClick={() => void run("draft", () => sendMail({ to: t.ok, cc: c.ok, subject: summary, body }, true))}>
              Save as draft
            </button>
            <button class="primary" disabled={!ready || busy} onClick={() => void run("sent", () => sendMail({ to: t.ok, cc: c.ok, subject: summary, body }, false))}>
              {busy ? "Sending…" : "Send"}
            </button>
          </>
        )}
      </div>
    </Dialog>
  );
}

/** Share one claude.ai link into one or more chats: from "Share a Claude link", or a paste or drop anywhere. */
function ShareLink({ start, onClose }: { start: string; onClose: () => void }) {
  const [url, setUrl] = useState(start);
  const [kind, setKind] = useState<CardKind | null>(null);
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [pick, setPick] = useState<Set<string>>(new Set(S.current.value && S.convs.value[S.current.value] ? [S.current.value] : []));
  const [done, setDone] = useState("");
  const clean = findLinks(url)[0] ?? "";
  const found = clean ? classifyLink(clean) : null;
  const k: CardKind = kind ?? ((found?.kind as CardKind) || "other");
  const chats = S.myConvs.value;
  const send = () => {
    if (!found || pick.size === 0) return;
    const card: LinkCard = { url: clean, kind: k, title: title.trim().slice(0, 120), desc: "" };
    const text = note.trim() ? `${note.trim()}\n${clean}` : clean;
    for (const c of pick) S.post(c, text, undefined, card);
    setDone(`Shared to ${pick.size} chat${pick.size === 1 ? "" : "s"}.`);
    setTimeout(onClose, 900);
  };
  return (
    <Dialog title="Share a Claude link" onClose={onClose}>
      <form
        class="share-link"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <label class="field">
          Link
          <input
            type="url"
            autoFocus={!start}
            placeholder="Paste a claude.ai link (Copy link in Claude's Share dialog)"
            value={url}
            onInput={(e) => setUrl((e.target as HTMLInputElement).value)}
          />
        </label>
        {clean && !found && <p class="small warn-text">That isn't a claude.ai link.</p>}
        {found && (
          <>
            <div class="row">
              <span>{cardIcon(k)}</span>
              {found.kind === "artifact" ? (
                <select aria-label="Kind" value={k} onChange={(e) => setKind((e.target as HTMLSelectElement).value as CardKind)}>
                  <option value="artifact">Artifact</option>
                  <option value="doc">Claude Doc</option>
                </select>
              ) : (
                <span class="muted small">{CARD_KINDS[k]}</span>
              )}
            </div>
            <label class="field">
              Title
              <input type="text" maxLength={120} autoFocus={!!start} placeholder="What is it?" value={title} onInput={(e) => setTitle((e.target as HTMLInputElement).value)} />
            </label>
            <label class="field">
              Note (optional)
              <input type="text" maxLength={500} value={note} onInput={(e) => setNote((e.target as HTMLInputElement).value)} />
            </label>
            <fieldset class="pick">
              <legend>Share to</legend>
              {chats.length === 0 ? (
                <p class="muted small">No chats yet.</p>
              ) : (
                <ul class="pick-list">
                  {chats.map((c) => (
                    <li key={c.id}>
                      <label class="check">
                        <input
                          type="checkbox"
                          checked={pick.has(c.id)}
                          onChange={(e) => {
                            const n = new Set(pick);
                            if ((e.target as HTMLInputElement).checked) n.add(c.id);
                            else n.delete(c.id);
                            setPick(n);
                          }}
                        />
                        {c.kind === "group" ? `# ${c.name}` : S.convTitle(c)}
                      </label>
                    </li>
                  ))}
                </ul>
              )}
            </fieldset>
            {k !== "chat" && (
              <p class="muted small">
                This link opens only for people who have access in Claude. If someone here doesn't, add them in Claude's Share dialog (invite by email).
              </p>
            )}
          </>
        )}
        <div class="row">
          <button type="submit" class="primary" disabled={!found || pick.size === 0 || !!done}>
            Share
          </button>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          {done && <span class="small">{done}</span>}
        </div>
        <p class="muted small">Tip: copy a link in Claude, then press Ctrl+V anywhere in Messenger (outside a text box), or drag a link onto it.</p>
      </form>
    </Dialog>
  );
}

/** Your picture: your Claude photo (the default), one you choose, or just your initial. */
function PictureSettings({ onClose }: { onClose: () => void }) {
  const uid = S.me.value?.uid ?? null;
  const p = uid ? S.people.value[uid] : undefined;
  const from = p?.picFrom ?? (p?.pic ? "claude" : undefined);
  const claude = S.myClaudePhoto.value;
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const check = () => {
    setChecking(true);
    void S.refreshMyPhoto().finally(() => setChecking(false));
  };
  useEffect(check, []);
  const choose = async (f: File | undefined) => {
    if (!f) return;
    setErr("");
    setBusy(true);
    try {
      S.setPicture(await S.smallPicture(f), "own");
    } catch {
      setErr("That file couldn't be used as a picture. Try a JPEG or PNG photo.");
    } finally {
      setBusy(false);
      if (file.current) file.current.value = "";
    }
  };
  return (
    <Dialog title="Profile picture" onClose={onClose}>
      <div class="picture-settings">
        <div class="row">
          <Avatar uid={uid} size={72} />
          <p class="muted small grow">
            {from === "own" && "You're using a picture you chose."}
            {from === "off" && "Pictures are off: people see your initial."}
            {(from === "claude" || from === undefined) &&
              (claude
                ? "You're using your Claude profile photo."
                : uid && S.names.value[uid]?.photo
                  ? "You see your Claude photo, but RoomTalk couldn't copy it to share, so others may see your initial. Choose a picture so everyone sees one."
                  : checking
                    ? "Checking your Claude profile photo…"
                    : "Claude doesn't give RoomTalk a profile photo for you, so people see your initial. If you just added one in Claude, reload RoomTalk, or choose a picture here instead.")}
          </p>
        </div>
        <div class="row">
          {claude && from !== "claude" && (
            <button disabled={busy} onClick={() => S.setPicture(claude, "claude")}>
              Use my Claude photo
            </button>
          )}
          <button class="primary" disabled={busy} onClick={() => file.current?.click()}>
            {busy ? "Preparing…" : "Choose a picture…"}
          </button>
          {!claude && from !== "own" && from !== "off" && (
            <button disabled={busy || checking} onClick={check}>
              Check again
            </button>
          )}
          {from !== "off" && (p?.pic || claude) && (
            <button disabled={busy} onClick={() => S.setPicture("", "off")}>
              Show my initial instead
            </button>
          )}
          <input ref={file} type="file" accept="image/*" hidden onChange={(e) => void choose((e.target as HTMLInputElement).files?.[0])} />
        </div>
        {err && <p class="error small">{err}</p>}
        {!claude && S.myPhotoSeen.value && <p class="muted small">From Claude: {S.myPhotoSeen.value}</p>}
        <p class="muted small">Everyone in this RoomTalk sees this picture in chats and the sidebar, including people on other Claude accounts. A small square copy is kept with your name here.</p>
      </div>
    </Dialog>
  );
}

function NotifySettings({ onClose }: { onClose: () => void }) {
  const [inst, setInst] = useState<string>("");
  useEffect(() => {
    void S.installState().then(setInst, () => {});
  }, []);
  const q = S.notifyPrefs.value.quiet;
  const ns = S.notifyState.value;
  return (
    <Dialog title="Notifications" onClose={onClose}>
      <div class="notify-settings">
        <section>
          <h3>On this device</h3>
          <p class="muted small">
            {ns === "granted" && "System notifications are on. While this window is open you get a short note in the corner instead."}
            {ns === "ask" && "System notifications are off. While the page is open you still get a short note in the corner."}
            {ns === "denied" && "System notifications were turned down. Allow them in the app's permissions to get them back."}
            {ns === "unavailable" &&
              "System notifications need the Claude desktop app with RoomTalk installed. While the page is open you get a short note in the corner."}
          </p>
          <div class="row">
            {ns === "ask" && <button onClick={() => void S.enableNotifications()}>Turn on system notifications</button>}
            {inst === "available" && <button onClick={() => void S.install().then(setInst)}>Install as a desktop app</button>}
          </div>
        </section>

        <section>
          <h3>Quiet hours</h3>
          <label class="check">
            <input type="checkbox" checked={q.on} onChange={(e) => S.setQuiet({ ...q, on: (e.target as HTMLInputElement).checked })} />
            Don't notify between
          </label>
          <div class="row">
            <input type="time" aria-label="Quiet from" value={q.from} disabled={!q.on} onChange={(e) => S.setQuiet({ ...q, from: (e.target as HTMLInputElement).value })} />
            <span>and</span>
            <input type="time" aria-label="Quiet until" value={q.to} disabled={!q.on} onChange={(e) => S.setQuiet({ ...q, to: (e.target as HTMLInputElement).value })} />
          </div>
          <label class="check">
            <input type="checkbox" checked={q.mentions} disabled={!q.on} onChange={(e) => S.setQuiet({ ...q, mentions: (e.target as HTMLInputElement).checked })} />
            Still notify when someone @mentions me
          </label>
          <p class="muted small">Times are this device's local time.</p>
        </section>

        <RingtoneSettings />


        <section>
          <h3>Each chat</h3>
          <p class="muted small">New chats: direct messages notify for every message, groups only for mentions. Muted chats never notify and leave the badge count.</p>
          {S.myConvs.value.length === 0 ? (
            <p class="muted small">No chats yet.</p>
          ) : (
            <ul class="notify-list">
              {S.myConvs.value.map((c) => (
                <li key={c.id}>
                  <span class="grow">{c.kind === "group" ? `# ${c.name}` : S.convTitle(c)}</span>
                  <BellSelect conv={c} />
                </li>
              ))}
            </ul>
          )}
        </section>
        <p class="muted small">These settings are kept on this device only.</p>
      </div>
    </Dialog>
  );
}

/** The incoming-call sound on this device. */
function RingtoneSettings() {
  const [err, setErr] = useState("");
  const choice = ringChoice.value;
  const pick = (v: "builtin" | "custom" | "off") => () => setRingChoice(v);
  return (
    <>
    <section>
      <h3>New message sound</h3>
      <label class="check">
        <input type="checkbox" checked={msgSound.value} onChange={(e) => setMsgSound((e.target as HTMLInputElement).checked)} />
        Play a short chime for new messages
      </label>
      <div class="row">
        <button onClick={() => playChime(true)}>Play it</button>
      </div>
      <p class="muted small">It follows each chat&apos;s setting (All, Mentions, Mute) and quiet hours, and stays quiet while you&apos;re Busy or on a call, or reading that chat.</p>
    </section>
    <section>
      <h3>Incoming call sound</h3>
      <label class="check">
        <input type="radio" name="ring" checked={choice === "builtin"} onChange={pick("builtin")} />
        Built-in ringtone
      </label>
      <label class="check">
        <input type="radio" name="ring" checked={choice === "custom"} disabled={!customName.value} onChange={pick("custom")} />
        My own sound{customName.value ? `: ${customName.value}` : " (pick a file below)"}
      </label>
      <label class="check">
        <input type="radio" name="ring" checked={choice === "off"} onChange={pick("off")} />
        No sound
      </label>
      <div class="row">
        <label class="file">
          Pick a sound file…
          <input
            type="file"
            accept="audio/*"
            onChange={async (e) => {
              const el = e.target as HTMLInputElement;
              const f = el.files?.[0];
              el.value = "";
              if (f) setErr(await setCustomRingtone(f));
            }}
          />
        </label>
        {customName.value && <button onClick={() => void clearCustomRingtone()}>Remove my sound</button>}
        {choice !== "off" && <button onClick={previewRingtone}>Play it</button>}
      </div>
      {err && <p class="error small">{err}</p>}
      <p class="muted small">Your sound file stays in this browser. Muted chats and quiet hours don&apos;t ring; the call still shows on the page.</p>
    </section>
    </>
  );
}

function roleLabel(r: Role): string {
  return ROLES.find((x) => x.id === r)?.label ?? r;
}

/**
 * The three-dot menu beside a person: rename, level, and add to or delete from
 * your contacts. What you may do depends on your level; the rest is left out.
 */
function PersonMenu({ u }: { u: string }) {
  const [at, setAt] = useState<{ top: number; left: number } | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState("");
  const btn = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const uid = S.me.value!.uid;
  const self = u === uid;
  const admin = S.myRole.value === "admin";
  const close = () => (setAt(null), setRenaming(false));
  useEffect(() => {
    if (!at) return;
    const away = (e: Event) => {
      const t = e.target as Node;
      if (!box.current?.contains(t) && !btn.current?.contains(t)) close();
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && (close(), btn.current?.focus());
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
    const r = btn.current!.getBoundingClientRect();
    // Below the button, kept inside the window.
    setAt({ top: Math.min(r.bottom + 4, window.innerHeight - 250), left: Math.max(8, Math.min(r.left, window.innerWidth - 240)) });
  };
  const name = S.nameOf(u);
  const pendingRole = S.outbox.value.find((r) => r.type === "role" && (r as { uid: string }).uid === u) as { role: Role } | undefined;
  const role = pendingRole?.role ?? S.roleOf(u);
  const canRename = admin || self;
  const canLevel = admin && !self && !S.isOwnerUid(u);
  const mine = contacts.value.has(u);
  return (
    <>
      <button ref={btn} class="side-more" title={self ? "Your name" : `More for ${name}`} aria-label={self ? "Your name" : `More for ${name}`} aria-haspopup="menu" aria-expanded={!!at} onClick={open}>
        ⋮
      </button>
      {at && (
        <div ref={box} class="menu" role="menu" style={{ top: `${at.top}px`, left: `${at.left}px` }}>
          {renaming ? (
            <form
              class="menu-form"
              onSubmit={(e) => {
                e.preventDefault();
                S.setNick(u, draft);
                close();
              }}
            >
              <label class="small muted" for={`nick-${u}`}>
                {self ? "Your name in Messenger" : `Name for ${S.givenName(u) || name}`}
              </label>
              <input
                id={`nick-${u}`}
                value={draft}
                maxLength={40}
                placeholder={S.givenName(u) || "Name"}
                onInput={(e) => setDraft((e.target as HTMLInputElement).value)}
                ref={(el) => void (el && document.activeElement !== el && el.focus())}
              />
              <p class="small muted">Everyone sees this name. Save it empty to go back to the Claude name.</p>
              <div class="menu-row">
                <button class="small primary" type="submit">
                  Save
                </button>
                <button class="small" type="button" onClick={close}>
                  Cancel
                </button>
              </div>
            </form>
          ) : (
            <>
              {canRename && (
                <button
                  role="menuitem"
                  onClick={() => {
                    setDraft(S.people.value[u]?.nick ?? "");
                    setRenaming(true);
                  }}
                >
                  Rename…
                </button>
              )}
              {!self && (
                <>
                  <div class="menu-head">Level{pendingRole ? " (saving…)" : ""}</div>
                  {canLevel ? (
                    ROLES.map((x) => (
                      <button key={x.id} role="menuitemradio" aria-checked={x.id === role} title={x.can} onClick={() => (x.id !== role && S.setRole(u, x.id), close())}>
                        <span class="menu-check" aria-hidden="true">
                          {x.id === role ? "✓" : ""}
                        </span>
                        {x.label}
                      </button>
                    ))
                  ) : (
                    <div class="menu-note" title={ROLES.find((x) => x.id === role)?.can}>
                      {roleLabel(role)}
                      {S.isOwnerUid(u) ? " (owner)" : ""}
                      {admin ? "" : " · only an Admin can change it"}
                    </div>
                  )}
                  <div class="menu-sep" />
                  {mine ? (
                    <button role="menuitem" class="danger" title="Takes them off your Contacts list. Your chats with them stay." onClick={() => (removeContact(u), close())}>
                      Delete contact
                    </button>
                  ) : (
                    <button role="menuitem" onClick={() => (addContact(u), close())}>
                      Add to contacts
                    </button>
                  )}
                </>
              )}
            </>
          )}
        </div>
      )}
    </>
  );
}

function SearchView() {
  const [all, setAll] = useState<"idle" | "loading" | "done">("idle");
  const q = parseQuery(S.searchQ.value);
  const uid = S.me.value!.uid;
  const results: { conv: Conv; m: S.ViewMsg; plain: string }[] = [];
  if (!isEmpty(q))
    for (const conv of S.myConvs.value) {
      if (!conv.members.includes(uid)) continue;
      const chat = conv.kind === "group" ? conv.name : S.convTitle(conv);
      for (const m of S.messagesOf(conv.id)) {
        if (m.pending) continue;
        const plain = S.plainText(m.text);
        if (matches(q, m, plain, chat, S.nameOf(m.by))) results.push({ conv, m, plain });
      }
    }
  results.sort((a, b) => b.m.t - a.m.t);
  const shown = results.slice(0, 200);
  return (
    <main class="main" aria-label="Search results">
      <header class="conv-head">
        <button class="icon back" onClick={() => (S.searchQ.value = "")} aria-label="Close search">
          ‹
        </button>
        <div class="grow">
          <h1>Search</h1>
          <p class="muted small">
            {isEmpty(q) ? "Type a word, or use in:, from:, has:file, has:link, has:claude-link" : `${results.length} result${results.length === 1 ? "" : "s"}${results.length > shown.length ? `, newest ${shown.length} shown` : ""}`}
          </p>
        </div>
        <button
          disabled={all !== "idle"}
          onClick={() => {
            setAll("loading");
            void S.loadAllHistory().then(() => setAll("done"), () => setAll("idle"));
          }}
        >
          {all === "loading" ? "Loading…" : all === "done" ? "All history loaded" : "Search all history"}
        </button>
      </header>
      <div class="msgs">
        {!isEmpty(q) && results.length === 0 && (
          <p class="muted center-text">No messages found{all === "done" ? "." : " in recent history. Try Search all history."}</p>
        )}
        <ul class="results">
          {shown.map(({ conv, m, plain }) => (
            <li key={m.id}>
              <button
                class="result"
                onClick={() => {
                  S.focusMsg.value = m.id;
                  S.searchQ.value = "";
                  S.openConv(conv.id);
                }}
              >
                <span class="result-meta">
                  <strong>{conv.kind === "group" ? `# ${conv.name}` : S.convTitle(conv)}</strong>
                  <span class="muted small">
                    {S.nameOf(m.by)} · {dayLabel(m.t)} {timeFmt.format(m.t)}
                    {m.thr ? " · in a thread" : ""}
                  </span>
                </span>
                <span class="result-text">{snippet(plain || m.file?.name || m.card?.title || "", q.terms)}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </main>
  );
}

/** About 160 characters around the first match, with matches marked. */
function snippet(text: string, terms: string[]) {
  const flat = text.replace(/\s+/g, " ");
  const low = fold(flat);
  const first = terms.length ? Math.max(0, Math.min(...terms.map((t) => low.indexOf(t)).filter((i) => i >= 0), flat.length)) : 0;
  const start = Math.max(0, first - 50);
  const part = flat.slice(start, start + 160);
  const lowPart = fold(part);
  const out: (string | preact.JSX.Element)[] = [];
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
    out.push(<mark key={hit}>{part.slice(hit, hit + len)}</mark>);
    i = hit + len;
  }
  return (
    <>
      {start > 0 && "…"}
      {out}
      {start + 160 < flat.length && "…"}
    </>
  );
}

/** Call in a chat: joins the call already running there, or starts one. */
function CallButton({ conv }: { conv: string }) {
  const { secret, live: a } = callTarget(conv);
  const c = S.convs.value[conv];
  const other = c?.kind === "dm" ? c.members.find((u) => u !== S.me.value?.uid) : undefined;
  const off = !a && !!other && statusOf(other) === "offline";
  return (
    <a
      class={`btn ${a ? "call-live" : ""}`}
      href={joinLink(secret, S.convs.value[conv]?.kind === "dm", !a)}
      target="_blank"
      rel="opener"
      title={a ? `Join the call ${S.nameOf(a.by)} started at ${new Date(a.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : "Start a voice or video call in this chat"}
      onClick={(e) => (popCall(e, secret), callClicked(conv, secret))}
    >
      <Phone tone={off ? "off" : "ok"} /> {a ? "Join call" : "Call"}
    </a>
  );
}

/** The small Call link beside a person's name. */
function PersonCall({ uid }: { uid: string }) {
  if (!uid) return null;
  const { secret, live } = callTarget(S.dmIdWith(uid));
  const label = live ? `Join the call with ${S.nameOf(uid)}` : `Call ${S.nameOf(uid)}`;
  const off = !live && statusOf(uid) === "offline";
  return (
    <a
      class={`side-call ${live ? "call-live" : ""}`}
      href={joinLink(secret, true, !live)}
      target="_blank"
      rel="opener"
      title={label}
      aria-label={label}
      onClick={(e) => (popCall(e, secret), personCallClicked(uid, secret))}
    >
      <Phone tone={off ? "off" : "ok"} />
    </a>
  );
}

/** An incoming call: who is calling, with Join. */
function Ring() {
  const r = ringing.value;
  if (!r) return null;
  const c = S.convs.value[r.conv];
  const where = c && c.kind === "group" ? ` in ${S.convTitle(c)}` : "";
  return (
    <div class="ring" role="alertdialog" aria-label="Incoming call">
      <span class="ring-icon" aria-hidden="true">
        <Phone />
      </span>
      <div class="ring-text">
        <span>
          <strong>{S.nameOf(r.by)}</strong> is calling{where}
        </span>
        <span class="small">{soundBlocked.value ? "Click anywhere on this page to hear the ringtone. " : ""}The call opens in its own window, or in your browser.</span>
      </div>
      <div class="ring-actions">
        <a class="btn primary" href={joinLink(r.secret, c?.kind === "dm")} target="_blank" rel="opener" onClick={(e) => (popCall(e, r.secret), answerRing())}>
          Join
        </a>
        <button onClick={stopRinging}>Dismiss</button>
      </div>
    </div>
  );
}

/** A short in-page note about a new message in another chat. */
function Toast() {
  const t = S.toast.value;
  useEffect(() => {
    if (!t) return;
    const h = setTimeout(() => S.toast.value?.at === t.at && (S.toast.value = null), 6000);
    return () => clearTimeout(h);
  }, [t?.at]);
  if (!t || t.conv === S.current.value) return null;
  return (
    <div class="toast" role="status">
      <button
        class="toast-body"
        onClick={() => {
          S.toast.value = null;
          S.searchQ.value = "";
          S.openConv(t.conv);
        }}
      >
        {t.text.length > 160 ? `${t.text.slice(0, 160)}…` : t.text}
      </button>
      <button class="icon" aria-label="Dismiss" onClick={() => (S.toast.value = null)}>
        ×
      </button>
    </div>
  );
}

function BellSelect({ conv, label }: { conv: Conv; label?: string }) {
  const mode = S.chatMode(conv.id);
  return (
    <select
      class={`bell ${mode}`}
      aria-label={label ?? `Notifications for ${S.convTitle(conv)}`}
      title="Notifications for this chat"
      value={mode}
      onChange={(e) => S.setChatMode(conv.id, (e.target as HTMLSelectElement).value as NotifyMode)}
    >
      {MODES.map((m) => (
        <option key={m.id} value={m.id}>
          {m.id === "mute" ? "🔕" : "🔔"} {m.label}
        </option>
      ))}
    </select>
  );
}

/** The three-dot menu beside a group: rename it, or delete it with everything in it. */
function GroupMenu({ c }: { c: Conv }) {
  const [at, setAt] = useState<{ top: number; left: number } | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [draft, setDraft] = useState("");
  const btn = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const close = () => (setAt(null), setRenaming(false));
  useEffect(() => {
    if (!at) return;
    const away = (e: Event) => {
      const t = e.target as Node;
      if (!box.current?.contains(t) && !btn.current?.contains(t)) close();
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && (close(), btn.current?.focus());
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", key);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", key);
      window.removeEventListener("resize", close);
    };
  }, [at]);
  const canRename = S.canRenameGroup(c);
  const canDelete = S.canDeleteGroup(c);
  const saving = S.outbox.value.find((r) => r.type === "renconv" && (r as { conv: string }).conv === c.id) as { name: string } | undefined;
  const open = () => {
    if (at) return close();
    const r = btn.current!.getBoundingClientRect();
    setAt({ top: Math.min(r.bottom + 4, window.innerHeight - 200), left: Math.max(8, Math.min(r.left, window.innerWidth - 240)) });
  };
  return (
    <>
      <button ref={btn} class="side-more" title={`More for ${c.name}`} aria-label={`More for ${c.name}`} aria-haspopup="menu" aria-expanded={!!at} onClick={open}>
        ⋮
      </button>
      {at && (
        <div ref={box} class="menu" role="menu" style={{ top: `${at.top}px`, left: `${at.left}px` }}>
          {renaming ? (
            <form
              class="menu-form"
              onSubmit={(e) => {
                e.preventDefault();
                S.renameGroup(c.id, draft);
                close();
              }}
            >
              <label class="small muted" for={`gname-${c.id}`}>
                Group name
              </label>
              <input
                id={`gname-${c.id}`}
                value={draft}
                maxLength={80}
                required
                onInput={(e) => setDraft((e.target as HTMLInputElement).value)}
                ref={(el) => void (el && document.activeElement !== el && el.focus())}
              />
              <div class="menu-row">
                <button class="small primary" type="submit" disabled={!draft.trim()}>
                  Save
                </button>
                <button class="small" type="button" onClick={close}>
                  Cancel
                </button>
              </div>
            </form>
          ) : (
            <>
              {canRename ? (
                <button
                  role="menuitem"
                  onClick={() => {
                    setDraft(saving?.name ?? c.name);
                    setRenaming(true);
                  }}
                >
                  Rename…{saving ? " (saving…)" : ""}
                </button>
              ) : (
                <div class="menu-note">Only someone in the group who can send, or an Admin, can rename it.</div>
              )}
              {canDelete ? (
                <button role="menuitem" class="danger" onClick={() => (close(), setDeleting(true))}>
                  Delete…
                </button>
              ) : (
                <div class="menu-note">Only an Admin, or whoever made the group, can delete it.</div>
              )}
            </>
          )}
        </div>
      )}
      {deleting && <Members conv={c} startDeleting onClose={() => setDeleting(false)} />}
    </>
  );
}

function ConvList({ fold, title, items, empty, find }: { fold: string; title: string; items: Conv[]; empty: string; find: string }) {
  const unread = items.reduce((t, c) => t + (S.chatMode(c.id) === "mute" ? 0 : S.unreadOf(c.id)), 0);
  return (
    <Fold id={fold} title={title} count={items.length} unread={unread} open={!!find}>
      {items.length === 0 ? (
        <p class="side-empty">{empty}</p>
      ) : (
        <ul class="side-list">
          {items.map((c) => {
            const n = S.unreadOf(c.id);
            const at = S.mentionsOf(c.id);
            const typing = S.peers.value.some((p) => p.typing === c.id && !p.isMe);
            return (
              <li key={c.id} class="side-row">
                <button class={`side-item ${S.current.value === c.id ? "active" : ""} ${n ? "unread" : ""}`} onClick={() => S.openConv(c.id)}>
                  {c.kind === "group" ? <span class="hash" aria-hidden="true">#</span> : <StatusDot uid={c.members.find((u) => u !== S.me.value?.uid) ?? ""} />}
                  <span class="grow">{S.convTitle(c)}</span>
                  {typing && <span class="typing-dot" title="typing">…</span>}
                  {at > 0 && <span class="badge at" title={`${at} mention${at === 1 ? "" : "s"}`}>@</span>}
                  {S.chatMode(c.id) === "mute" && <span class="muted-mark" title="Muted" aria-label="muted">🔕</span>}
                  {n > 0 && <span class={`badge ${S.chatMode(c.id) === "mute" ? "quiet" : ""}`}>{n}</span>}
                </button>
                {CALL_URL && S.myRole.value !== "reader" && c.kind === "dm" && <PersonCall uid={c.members.find((u) => u !== S.me.value?.uid) ?? ""} />}
                {c.kind === "group" && <GroupMenu c={c} />}
                {c.kind === "dm" && c.members.some((u) => u !== S.me.value?.uid) && <PersonMenu u={c.members.find((u) => u !== S.me.value?.uid)!} />}
              </li>
            );
          })}
        </ul>
      )}
    </Fold>
  );
}

/** Which sidebar sections are folded, kept on this device. */
const folded = signal<Record<string, boolean>>((() => {
  try {
    return JSON.parse(localStorage.getItem("cm.fold") ?? "{}") ?? {};
  } catch {
    return {};
  }
})());

/** A sidebar section whose title folds and unfolds it; folded, it shows how many unread messages it holds. */
function Fold({ id, title, count, unread, open, extra, children }: { id: string; title: string; count: number; unread: number; open: boolean; extra?: preact.ComponentChildren; children: preact.ComponentChildren }) {
  const shut = !open && !!folded.value[id];
  const toggle = () => {
    folded.value = { ...folded.value, [id]: !shut };
    try {
      localStorage.setItem("cm.fold", JSON.stringify(folded.value));
    } catch {}
  };
  return (
    <section>
      <h2 class="side-title">
        <button class="link side-toggle side-fold" aria-expanded={!shut} title={shut ? `Show ${title}${count ? ` (${count})` : ""}` : `Hide ${title}`} onClick={toggle}>
          {title}
          <span class="fold-arrow" aria-hidden="true">{shut ? "▸" : "▾"}</span>
        </button>
        {extra}
        {shut && unread > 0 && <span class="badge">{unread}</span>}
      </h2>
      {!shut && children}
    </section>
  );
}

/** The gear at the bottom of the sidebar: Notifications, and Admin for admins. */
function SettingsMenu({ onPick }: { onPick: (d: "notify" | "admin" | "picture") => void }) {
  const [at, setAt] = useState<{ bottom: number; left: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const close = () => setAt(null);
  useEffect(() => {
    if (!at) return;
    const away = (e: Event) => {
      const t = e.target as Node;
      if (!box.current?.contains(t) && !btn.current?.contains(t)) close();
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && (close(), btn.current?.focus());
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
    const r = btn.current!.getBoundingClientRect();
    // Above the gear, kept inside the window.
    setAt({ bottom: window.innerHeight - r.top + 4, left: Math.max(8, Math.min(r.left, window.innerWidth - 240)) });
  };
  const pick = (d: "notify" | "admin" | "picture") => (close(), onPick(d));
  return (
    <>
      <button ref={btn} class="side-gear" title="Settings" aria-label="Settings" aria-haspopup="menu" aria-expanded={!!at} onClick={open}>
        <span aria-hidden="true">⚙</span> Settings
      </button>
      {at && (
        <div ref={box} class="menu" role="menu" style={{ bottom: `${at.bottom}px`, left: `${at.left}px` }}>
          <div class="menu-head">Settings</div>
          <button role="menuitem" onClick={() => pick("picture")}>
            Profile picture
          </button>
          <button role="menuitem" onClick={() => pick("notify")}>
            Notifications
          </button>
          {S.myRole.value === "admin" && (
            <button role="menuitem" onClick={() => pick("admin")}>
              Admin
            </button>
          )}
        </div>
      )}
    </>
  );
}

/** The words of the search box that name a chat or a person (search operators like from: are left out). */
function nameFilter(q: string): string {
  return q
    .split(/\s+/)
    .filter((w) => w && !w.includes(":"))
    .join(" ")
    .toLowerCase();
}

function nameHas(name: string, find: string): boolean {
  return !find || name.toLowerCase().includes(find);
}

function SystemBar() {
  const [inst, setInst] = useState<string>("");
  useEffect(() => {
    void S.installState().then(setInst, () => {});
  }, []);
  const pending = S.outbox.value.filter((r) => r.type === "post").length;
  return (
    <div class="sysbar">
      {!S.relayOnline.value && (
        <p class="warn">
          Nobody who can save messages (the owner or an Editor) has RoomTalk open, so new messages can't be saved yet. People here now still see them
          live. They stay on this device{pending ? ` (${pending} yours waiting)` : ""}
          {S.carried.value ? `, with ${S.carried.value} from others you heard,` : ""} and are saved as soon as one of them opens RoomTalk, even if the
          sender has left by then.
        </p>
      )}
      {S.notifyState.value === "ask" && (
        <button class="link" onClick={() => void S.enableNotifications()}>
          Turn on notifications
        </button>
      )}
      {inst === "available" && (
        <button class="link" onClick={() => void S.install().then(setInst)}>
          Install as a desktop app
        </button>
      )}
      {S.notice.value && <p class="warn">{S.notice.value}</p>}
    </div>
  );
}

// ---- dialogs ---------------------------------------------------------------

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: preact.ComponentChildren }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);
  return (
    <div class="scrim" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div class="dialog" role="dialog" aria-modal="true" aria-label={title}>
        <div class="dialog-head">
          <h2>{title}</h2>
          <button class="icon" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function PeoplePicker({ people, picked, setPicked }: { people: string[]; picked: string[]; setPicked: (v: string[]) => void }) {
  if (people.length === 0) return <p class="muted">Nobody else has opened the app yet. Invite people first.</p>;
  return (
    <ul class="picker">
      {people.map((u) => (
        <li key={u}>
          <label>
            <input type="checkbox" checked={picked.includes(u)} onChange={(e) => setPicked((e.target as HTMLInputElement).checked ? [...picked, u] : picked.filter((x) => x !== u))} />
            <span>{S.nameOf(u)}</span>
            {S.names.value[u]?.guest && <span class="tag">guest</span>}
          </label>
        </li>
      ))}
    </ul>
  );
}

function NewGroup({ people, onClose }: { people: string[]; onClose: () => void }) {
  const [name, setName] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const create = () => {
    if (!name.trim()) return;
    const id = S.createGroup(name, picked);
    onClose();
    waitFor(() => !!S.convs.value[id], () => S.openConv(id));
  };
  return (
    <Dialog title="New group" onClose={onClose}>
      <label class="field">
        <span>Group name</span>
        <input type="text" maxLength={80} value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} autoFocus />
      </label>
      <p class="label">Members</p>
      <PeoplePicker people={people} picked={picked} setPicked={setPicked} />
      <div class="dialog-actions">
        <button onClick={onClose}>Cancel</button>
        <button class="primary" disabled={!name.trim()} onClick={create}>
          Create group
        </button>
      </div>
    </Dialog>
  );
}

function NewDm({ people, onClose }: { people: string[]; onClose: () => void }) {
  return (
    <Dialog title="New message" onClose={onClose}>
      {people.length === 0 ? (
        <p class="muted">Nobody else has opened the app yet. Invite people first.</p>
      ) : (
        <ul class="picker">
          {people.map((u) => (
            <li key={u}>
              <button
                class="side-item"
                onClick={() => {
                  const id = S.openDm(u);
                  onClose();
                  waitFor(() => !!S.convs.value[id], () => S.openConv(id));
                }}
              >
                <StatusDot uid={u} />
                <span class="grow">{S.nameOf(u)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}

function Invite({ onClose }: { onClose: () => void }) {
  const [copied, setCopied] = useState("");
  const isOwner = S.me.value?.isOwner;
  const copy = () =>
    navigator.clipboard.writeText(ARTIFACT_URL).then(
      () => setCopied("Link copied"),
      () => setCopied("Copy isn't allowed here. Select the link and copy it."),
    );
  return (
    <Dialog title="Invite people" onClose={onClose}>
      {!ARTIFACT_URL && (
        <p class="warn">
          This copy of Messenger doesn't know its own link yet. Open its page in Claude and copy the address from there, or finish the last step of the setup note.
        </p>
      )}
      {isOwner ? (
        <>
          {SHARE_PAGE && (
            <p>
              <a class="btn primary" href={SHARE_PAGE} target="_blank" rel="noopener noreferrer">
                Open the sharing page
              </a>
            </p>
          )}
          <ol class="steps">
            <li>
              On the page that opens in your browser, click <strong>Share</strong> (top right). If nothing opens, copy the link below into your browser.
            </li>
            <li>
              Type the person's email and choose <strong>Can interact</strong>. A free Claude account is enough, no organization needed.
            </li>
            <li>Send them the link below. They only open it and sign in to Claude; then they appear in the sidebar under Everyone else.</li>
          </ol>
          <p class="muted small">
            Messages are saved only while the owner or an Editor has RoomTalk open. To keep a room saving when you're away, choose <strong>Can edit</strong>{" "}
            for one or two people you trust instead. An Editor can also change or delete the app itself, and publish a new version of it.
          </p>
        </>
      ) : (
        <p>Only the owner can let new people in. Ask them to share the app with the person's email ("Can interact"), then send this link:</p>
      )}
      {ARTIFACT_URL && (
        <div class="copy-row">
          <code class="selectable">{ARTIFACT_URL}</code>
          <button onClick={copy}>Copy</button>
        </div>
      )}
      {copied && <p class="muted small">{copied}</p>}
    </Dialog>
  );
}

function waitFor(cond: () => boolean, then: () => void, ms = 15000) {
  const start = Date.now();
  const t = setInterval(() => {
    if (cond()) {
      clearInterval(t);
      then();
    } else if (Date.now() - start > ms) clearInterval(t);
  }, 150);
}

// ---- conversation ----------------------------------------------------------

function Welcome() {
  return (
    <main class="main welcome">
      <div class="center">
        <h1>Welcome to RoomTalk</h1>
        <p class="muted">Pick a conversation, start a group, or message someone from the sidebar.</p>
      </div>
    </main>
  );
}

const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric" });
const timeFmt = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

function dayLabel(t: number) {
  const d = new Date(t);
  const today = new Date();
  const y = new Date(Date.now() - 86400000);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === y.toDateString()) return "Yesterday";
  return dayFmt.format(d);
}

function ConvView({ conv }: { conv: Conv }) {
  const uid = S.me.value!.uid;
  const msgs = S.messagesOf(conv.id);
  const list = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [thread, setThread] = useState<string | null>(null);
  const [showMembers, setShowMembers] = useState(false);
  const [aboutDm, setAboutDm] = useState(false);
  const [history, setHistory] = useState<"idle" | "loading" | "done">("idle");
  const [catching, setCatching] = useState(false);
  const [talking, setTalking] = useState(false);
  const [dropping, setDropping] = useState(false);
  const stick = useRef(true);
  // Files dragged onto the chat, or pictures pasted with Ctrl+V, are shared like the 📎 button does.
  const canShare = S.myRole.value !== "reader";
  const hasFiles = (e: DragEvent) => !!e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files");
  const onDragOver = (e: DragEvent) => {
    if (!canShare || !hasFiles(e)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    if (!dropping) setDropping(true);
  };
  const onDragLeave = (e: DragEvent) => {
    const to = e.relatedTarget as Node | null;
    if (!to || !(e.currentTarget as HTMLElement).contains(to)) setDropping(false);
  };
  const onDrop = (e: DragEvent) => {
    setDropping(false);
    if (!canShare || !hasFiles(e)) return;
    e.preventDefault();
    for (const f of Array.from(e.dataTransfer?.files ?? [])) void F.sendFile(conv.id, f);
  };
  const onPaste = (e: ClipboardEvent) => {
    const files = Array.from(e.clipboardData?.files ?? []);
    if (!canShare || files.length === 0) return;
    e.preventDefault();
    const stamp = new Date().toISOString().slice(0, 16).replace("T", " ").replace(":", ".");
    for (const f of files) {
      const named = /^image\.(png|jpe?g|gif|webp)$/i.test(f.name) ? new File([f], `Pasted image ${stamp}.${f.name.split(".").pop()}`, { type: f.type }) : f;
      void F.sendFile(conv.id, named);
    }
  };

  useEffect(() => {
    const el = list.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [msgs.length, msgs[msgs.length - 1]?.text]);

  useEffect(() => {
    S.markRead(conv.id);
  }, [msgs.length]);

  const onScroll = () => {
    const el = list.current;
    if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  // Replies whose first message is loaded go in its thread; the rest stay in the list.
  const ids = new Set(msgs.map((m) => m.id));
  const replies = new Map<string, S.ViewMsg[]>();
  for (const m of msgs)
    if (m.thr && ids.has(m.thr)) {
      const l = replies.get(m.thr) ?? [];
      l.push(m);
      replies.set(m.thr, l);
    }
  const main = msgs.filter((m) => !(m.thr && ids.has(m.thr)));
  const parent = thread ? msgs.find((m) => m.id === thread) : undefined;

  // A search result: open its thread if it is a reply, then scroll to it.
  const focus = S.focusMsg.value;
  useEffect(() => {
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
      setTimeout(() => el?.classList.remove("flash"), 2000);
      S.focusMsg.value = null;
    });
  }, [focus, msgs.length]);

  const typers = S.peers.value.filter((p) => p.typing === conv.id && p.uid && p.uid !== uid).map((p) => S.nameOf(p.uid));
  const others = conv.members.filter((u) => u !== uid);

  let lastDay = "";
  let lastBy = "";
  let lastT = 0;

  return (
    <main class={`main ${dropping ? "dropping" : ""}`} aria-label={S.convTitle(conv)} onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop} onPaste={onPaste}>
      {dropping && (
        <div class="drop-zone" aria-hidden="true">
          <span>Drop to share in {S.convTitle(conv)}</span>
        </div>
      )}
      <header class="conv-head">
        <button class="icon back" onClick={() => S.openConv(null)} aria-label="Back to conversations">
          ‹
        </button>
        <div class="grow">
          <h1>{conv.id === S.claudeChat.value?.id ? "✨ @Claude" : conv.kind === "group" ? `# ${conv.name}` : S.convTitle(conv)}</h1>
          <p class="muted small">
            {conv.id === S.claudeChat.value?.id
              ? "Only you and Claude. Each answer uses your Claude usage"
              : conv.kind === "group"
                ? `${conv.members.length} member${conv.members.length === 1 ? "" : "s"}${conv.claude ? " and Claude" : ""}`
                : (
                  <>
                    <span class={`st-text st-${statusOf(others[0] ?? "")}`}>{STATUS_LABEL[statusOf(others[0] ?? "")]}</span>
                    {conv.claude ? " · Claude is here" : ""}
                  </>
                )}
            {(
              <>
                {" · "}
                <button class="link small" aria-expanded={aboutDm} onClick={() => setAboutDm(!aboutDm)}>
                  {S.encrypts(conv.id) ? "🔒 Encrypted" : "🔓 Not encrypted yet"}
                </button>
              </>
            )}
          </p>
        </div>
        {CALL_URL && S.myRole.value !== "reader" && <CallButton conv={conv.id} />}
        {hasConnectors() && (
          <button class="icon" title="Use connectors: pick one of your connectors and what to do" aria-label="Use connectors" onClick={() => startAction("any", conv.id)}>
            🔌
          </button>
        )}
        {S.canAsk() && (
          <button title="A summary of this chat, shown only to you" onClick={() => setCatching(true)}>
            ✨ Catch me up
          </button>
        )}
        {conv.claude && S.canAsk() && S.dictation() && S.myRole.value !== "reader" && (
          <button
            aria-pressed={talking}
            title="Talk to Claude by voice: you speak, Claude answers aloud, and both stay in the chat as messages. It uses your Claude usage."
            onClick={() => setTalking(!talking)}
          >
            🎙 {talking ? "Stop talking" : "Talk to Claude"}
          </button>
        )}
        {S.canAsk() && S.myRole.value !== "reader" && conv.id !== S.claudeChat.value?.id && conv.members.includes(S.me.value?.uid ?? "") && (
          <button
            title={
              conv.claude
                ? "Claude is in this chat but stays quiet until someone asks: the ✨ Ask Claude button or @Claude. Take Claude out; @Claude still works."
                : "Claude joins this chat and stays quiet until someone asks it (✨ Ask Claude beside Send, or @Claude). Each answer uses the asker's Claude usage."
            }
            onClick={() => S.setClaude(conv.id, !conv.claude)}
          >
            {conv.claude ? "✨ Remove Claude" : "✨ Add Claude"}
          </button>
        )}
        <BellSelect conv={conv} />
        {conv.kind === "group" && conv.id !== S.claudeChat.value?.id && <button onClick={() => setShowMembers(true)}>Members</button>}
      </header>

      {catching && <CatchUpPanel conv={conv} onClose={() => setCatching(false)} />}

      {aboutDm && (
        <div class="about-dm small">
          {S.encrypts(conv.id) && conv.kind === "group" ? (
            <p>
              New messages here are encrypted on your device with this group's key, which only the members' devices hold. The app's database, and the
              page that saves messages, only hold scrambled text. When someone leaves or is taken out, the next message makes a new key, so they can't read
              what comes after.
            </p>
          ) : S.encrypts(conv.id) ? (
            <p>
              New messages here are encrypted on your device for {S.convTitle(conv)}'s devices and yours. The app's database, and the owner's page that saves
              messages, only hold scrambled text.
            </p>
          ) : (
            <p>
              Messages here are not encrypted yet: {missingKeys(conv.members).map((u) => S.nameOf(u)).join(", ") || "you"} needs to open the latest version of
              RoomTalk once. After that, new messages are encrypted.
            </p>
          )}
          <p class="muted">
            Asking Claude here (✨, @Claude or Catch me up) sends the text you ask about to Claude from your device, outside this encryption. Nothing is
            sent unless you ask.
          </p>
          <p class="muted">
            Limits: who talks to whom, and when, is still visible. Files, reactions and posts shared from Claude are not encrypted. Someone who leaves keeps
            what they could already read. Each device has its own key kept in that browser; if
            the browser's site data is cleared, that device can't read older encrypted messages. Up to {MAX_DEVICES} devices per person.
          </p>
          <button class="link" onClick={() => setAboutDm(false)}>
            Close
          </button>
        </div>
      )}

      <div class="msgs" ref={list} onScroll={onScroll}>
        <div class="history">
          {history === "done" ? (
            <span class="muted small">Start of the conversation</span>
          ) : (
            <button
              class="link"
              disabled={history === "loading"}
              onClick={() => {
                setHistory("loading");
                void S.loadHistory(conv.id).then(() => setHistory("done"), () => setHistory("idle"));
              }}
            >
              {history === "loading" ? "Loading…" : "Load earlier messages"}
            </button>
          )}
        </div>
        {msgs.length === 0 && <p class="muted center-text">No messages yet. Say hello.</p>}
        {main.map((m) => {
          const day = dayLabel(m.t);
          const showDay = day !== lastDay;
          const grouped = !showDay && !m.via && !m.ai && m.by === lastBy && m.t - lastT < 5 * 60_000;
          lastDay = day;
          lastBy = m.ai ? "" : m.by;
          lastT = m.t;
          return (
            <div key={m.id}>
              {showDay && (
                <div class="day" role="separator">
                  <span>{day}</span>
                </div>
              )}
              <MsgItem
                conv={conv}
                m={m}
                grouped={grouped}
                editing={editing === m.id}
                setEditing={setEditing}
                replies={replies.get(m.id)}
                onThread={() => setThread(m.id)}
              />
            </div>
          );
        })}
      </div>

      <div class="typing" aria-live="polite">
        {S.asking.value[conv.id] ? "✨ Claude is thinking…" : typers.length > 0 && `${typers.join(", ")} ${typers.length === 1 ? "is" : "are"} typing…`}
      </div>
      <Uploads conv={conv.id} />
      {S.myRole.value === "reader" ? (
        <p class="composer muted small">You're read-only in this app. An Admin can change your level from the menu beside your name in their sidebar.</p>
      ) : (
        <>
          {talking && conv.claude && <Talk key={conv.id} conv={conv} onEnd={() => setTalking(false)} />}
          <Composer conv={conv.id} members={conv.members} group={conv.kind === "group"} onSend={(t, c) => S.post(conv.id, t, undefined, c)} onAsk={askHere(conv) ? (t) => S.askClaude(conv.id, t) : undefined} />
        </>
      )}
      {showMembers && <Members conv={conv} onClose={() => setShowMembers(false)} />}
      {parent && (
        <ThreadPanel
          conv={conv}
          parent={parent}
          replies={replies.get(parent.id) ?? []}
          editing={editing}
          setEditing={setEditing}
          onClose={() => setThread(null)}
        />
      )}
    </main>
  );
}

/** A message, or a call shown as one line. */
function MsgItem(props: MsgProps) {
  const m = props.m;
  const ev = m.del || m.ai || m.sealed ? null : callEvent(m.text);
  if (ev) return <CallNotice conv={props.conv.id} id={m.id} secret={ev.secret} />;
  return <MsgBody {...props} />;
}

/** A call's line in the chat, shown where it started: "Missed call from Ana", "Call · 12 min". */
function CallNotice({ conv, id, secret }: { conv: string; id: string; secret: string }) {
  const c = callsIn(conv).find((x) => x.secret === secret);
  if (!c || c.first !== id) return null;
  const l = callLine(c);
  const dm = S.convs.value[conv]?.kind === "dm";
  // Whoever started a group call ends it for everyone; the others leave it.
  const all = dm || c.by === S.me.value?.uid;
  return (
    <div id={`m-${id}`} class={`call-notice ${l.kind}`} role="note">
      <Phone tone={l.kind === "missed" ? "missed" : "ok"} />
      <span>{l.text}</span>
      <span class="muted">{timeFmt.format(c.at)}</span>
      {l.kind !== "missed" && l.kind !== "done" && (inCall(c) || all) && S.myRole.value !== "reader" &&
        (inCall(c) && !callLinked(secret) && CALL_URL ? (
          // No link to the call's tab from here (it opened in your browser): this link ends it there.
          <a
            class="btn small"
            href={endLink(secret, all)}
            target="_blank"
            rel="opener"
            title={dm ? "Ends the call for both of you. A small page opens in your browser and tells the call's tab to hang up." : all ? "Ends the call for everyone, because you started it. A small page opens in your browser and tells the call's tab." : "Takes you out of the call; it carries on for the others. A small page opens in your browser and tells the call's tab to hang up."}
            onClick={() => endCall(conv, secret, all)}
          >
            {all ? "End call" : "Leave call"}
          </a>
        ) : (
          <button class="small" title={dm ? "Ends the call for both of you" : all ? "Ends the call for everyone, because you started it" : "Takes you out of the call; it carries on for the others"} onClick={() => endCall(conv, secret, all)}>
            {!inCall(c) && l.kind === "ringing" ? "Decline" : all ? "End call" : "Leave call"}
          </button>
        ))}
    </div>
  );
}

type MsgProps = Parameters<typeof MsgBody>[0];

function MsgBody({
  conv,
  m,
  grouped = false,
  editing,
  setEditing,
  replies,
  onThread,
}: {
  conv: Conv;
  m: S.ViewMsg;
  grouped?: boolean;
  editing: boolean;
  setEditing: (id: string | null) => void;
  replies?: S.ViewMsg[];
  onThread?: () => void;
}) {
  const uid = S.me.value!.uid;
  const mine = m.by === uid;
  const [picking, setPicking] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [askOpen, setAskOpen] = useState(false);
  const canAct = S.myRole.value !== "reader" && !m.pending && !m.del;
  const canAskHere = canAct && !m.sealed && S.canAsk();
  const canRemove = !mine && S.myRole.value === "admin" && !m.pending && !m.del && !!m.wk;
  const rx = m.del ? [] : S.reactionsOf(m);
  const last = replies?.[replies.length - 1];
  return (
    <article id={`m-${m.id}`} class={`msg ${grouped ? "grouped" : ""} ${m.pending ? "pending" : ""}`}>
      {m.ai ? (
        <span class="ai-avatar" aria-hidden="true">
          ✨
        </span>
      ) : !grouped ? (
        <Avatar uid={m.by} size={34} />
      ) : (
        <span class="gutter-time">{timeFmt.format(m.t)}</span>
      )}
      <div class="msg-body">
        {m.ai && (
          <div class="msg-meta">
            <strong>Claude</strong>
            <span class="tag" title="Claude answered because this person asked; it used their Claude usage">
              asked by {S.nameOf(m.by)}
            </span>
            <time dateTime={new Date(m.t).toISOString()}>{timeFmt.format(m.t)}</time>
          </div>
        )}
        {!grouped && !m.ai && (
          <div class="msg-meta">
            <strong>{S.nameOf(m.by)}</strong>
            {S.names.value[m.by]?.guest && <span class="tag">guest</span>}
            {m.via === "claude" && <span class="tag" title="Shared from Claude">via Claude</span>}
            <time dateTime={new Date(m.t).toISOString()}>{timeFmt.format(m.t)}</time>
          </div>
        )}
        {m.del ? (
          <p class="muted deleted">{m.mod ? "Removed by an admin" : "Message deleted"}</p>
        ) : editing ? (
          <Composer
            conv={conv.id}
            members={conv.members}
            group={conv.kind === "group"}
            initial={m.text}
            onSend={(t) => {
              S.editMsg(conv.id, m, t);
              setEditing(null);
            }}
            onCancel={() => setEditing(null)}
          />
        ) : m.sealed === "opening" ? (
          <p class="muted small">🔒 Opening…</p>
        ) : m.sealed === "locked" ? (
          <p class="muted small">🔒 Encrypted before this device had a key. Open it on the device you used then.</p>
        ) : (
          m.text && <Markdown text={m.text} />
        )}
        {m.card && !m.del && <LinkCardView c={m.card} by={m.by} t={m.t} />}
        {m.file && !m.del && <Attachment f={m.file} />}
        {m.ed && !m.del && <span class="muted small">(edited)</span>}
        {mine && !m.ai && !m.del && <Tick conv={conv} m={m} />}
        {m.pending && !m.failed && <span class="muted small">{S.relayOnline.value ? "Sending…" : "Not saved yet: waiting for the owner or an Editor to open RoomTalk"}</span>}
        {m.failed && (
          <span class="error small">
            Not saved: {m.failed}.{" "}
            <button class="link" onClick={() => S.retry(m.id)}>
              Retry
            </button>{" "}
            <button class="link" onClick={() => S.discard(m.id)}>
              Remove
            </button>
          </span>
        )}
        {(rx.length > 0 || picking) && (
          <div class="reactions">
            {rx.map(([e, us]) => (
              <button
                key={e}
                class={`chip ${us.includes(uid) ? "on" : ""}`}
                title={us.map((u) => S.nameOf(u)).join(", ")}
                aria-label={`${e} ${us.length}: ${us.map((u) => S.nameOf(u)).join(", ")}`}
                aria-pressed={us.includes(uid)}
                disabled={!canAct}
                onClick={() => S.toggleReact(conv.id, m, e)}
              >
                {e} {us.length}
              </button>
            ))}
            {picking &&
              REACTIONS.map((e) => (
                <button
                  key={"p" + e}
                  class="chip pick"
                  aria-label={`React with ${e}`}
                  onClick={() => {
                    S.toggleReact(conv.id, m, e);
                    setPicking(false);
                  }}
                >
                  {e}
                </button>
              ))}
          </div>
        )}
        {replies && replies.length > 0 && onThread && (
          <button class="link small replies" onClick={onThread}>
            {replies.length} {replies.length === 1 ? "reply" : "replies"}
            {last && <span class="muted"> · last {dayLabel(last.t) === "Today" ? timeFmt.format(last.t) : dayLabel(last.t)}</span>}
          </button>
        )}
      </div>
      {removing && canRemove && (
        <div class="confirm-box small">
          Remove this message by {S.nameOf(m.by)} for everyone? It's noted in the moderation log.{" "}
          <button
            class="danger"
            onClick={() => {
              setRemoving(false);
              S.deleteMsg(conv.id, m);
            }}
          >
            Remove
          </button>{" "}
          <button onClick={() => setRemoving(false)}>Cancel</button>
        </div>
      )}
      {askOpen && canAskHere && (
        <AskForm
          conv={conv}
          m={m}
          onClose={() => setAskOpen(false)}
          onAsked={() => {
            setAskOpen(false);
            if (!m.thr) onThread?.();
          }}
        />
      )}
      {!editing && (canAct || (mine && !m.pending && !m.del)) && (
        <div class="msg-tools">
          {canAskHere && (
            <button class="icon" title="Ask Claude about this" aria-label="Ask Claude about this message" aria-expanded={askOpen} onClick={() => setAskOpen(!askOpen)}>
              ✨
            </button>
          )}
          {canAct && (
            <button class="icon" title="React" aria-label="Add a reaction" aria-expanded={picking} onClick={() => setPicking(!picking)}>
              ☺
            </button>
          )}
          {hasConnectors() && !m.del && !m.sealed && !!m.text && (
            <button class="icon" title="Use connectors with this message" aria-label="Use connectors with this message" onClick={() => startAction("any", conv.id, m.text)}>
              🔌
            </button>
          )}
          {canAct && onThread && (
            <button class="icon" title="Reply in thread" aria-label="Reply in thread" onClick={onThread}>
              💬
            </button>
          )}
          {mine && !m.pending && !m.del && (
            <>
              {!m.sealed && <button class="icon" title="Edit" aria-label="Edit message" onClick={() => setEditing(m.id)}>
                ✎
              </button>}
              <button class="icon" title="Delete" aria-label="Delete message" onClick={() => S.deleteMsg(conv.id, m)}>
                🗑
              </button>
            </>
          )}
          {canRemove && (
            <button class="icon" title="Remove (admin)" aria-label="Remove message as admin" onClick={() => setRemoving(true)}>
              🗑
            </button>
          )}
        </div>
      )}
    </article>
  );
}

/** Ask Claude about one message: only that message and the question are sent. */
function AskForm({ conv, m, onClose, onAsked }: { conv: Conv; m: S.ViewMsg; onClose: () => void; onAsked: () => void }) {
  const [q, setQ] = useState("");
  const what = m.file ? "this file's name and size (not its contents)" : m.card ? "this message and its link card (Claude can't open the link)" : "this message";
  return (
    <form
      class="ask-form small"
      onSubmit={(e) => {
        e.preventDefault();
        if (!q.trim()) return;
        void S.askAboutMsg(conv.id, m, q);
        onAsked();
      }}
    >
      <label class="field">
        Ask Claude about this
        <input type="text" autoFocus maxLength={300} placeholder="e.g. Summarize it, or what should we decide?" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
      </label>
      <p class="muted">
        Claude gets only {what}, plus your question. The answer is posted in the thread for everyone here, marked as asked by you. It uses your Claude usage.
        {S.encrypts(conv.id) && " This chat is encrypted: asking sends this message's text to Claude, outside the encryption."}
      </p>
      <div class="row">
        <button type="submit" class="primary" disabled={!q.trim()}>
          Ask
        </button>
        <button type="button" onClick={onClose}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/** Catch me up: a summary only the asker sees. */
function CatchUpPanel({ conv, onClose }: { conv: Conv; onClose: () => void }) {
  const [state, setState] = useState<"ready" | "working" | S.CatchUp>("ready");
  const go = () => {
    setState("working");
    void S.catchUp(conv.id).then((r) => setState(r ?? "ready"));
  };
  return (
    <div class="catchup small" role="region" aria-label="Catch me up">
      <div class="row">
        <strong class="grow">✨ Catch me up</strong>
        <button class="icon" aria-label="Close" onClick={onClose}>
          ✕
        </button>
      </div>
      {state === "ready" && (
        <>
          <p class="muted">
            Claude summarizes your unread messages here (or the latest ones, if you're up to date), at most 80 messages. Only you see the summary; nothing is
            posted. It reads more than a single ask, so it uses more of your Claude usage.
            {S.encrypts(conv.id) && " This chat is encrypted: this sends those messages' text to Claude, outside the encryption."}
          </p>
          <button class="primary" onClick={go}>
            Summarize
          </button>
        </>
      )}
      {state === "working" && <p class="muted">Claude is reading…</p>}
      {typeof state === "object" && (
        <>
          <p class="muted">
            {state.count === 0 ? "" : state.since === "unread" ? `Your ${state.count} unread messages:` : `The last ${state.count} messages:`}
          </p>
          <Markdown text={state.text} />
          <p class="muted">Only you see this.</p>
          <button onClick={go}>Again</button>
        </>
      )}
    </div>
  );
}

function ThreadPanel({
  conv,
  parent,
  replies,
  editing,
  setEditing,
  onClose,
}: {
  conv: Conv;
  parent: S.ViewMsg;
  replies: S.ViewMsg[];
  editing: string | null;
  setEditing: (id: string | null) => void;
  onClose: () => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [replies.length]);
  return (
    <aside class="thread" aria-label="Thread">
      <header class="conv-head">
        <div class="grow">
          <h2>Thread</h2>
          <p class="muted small">{conv.kind === "group" ? `# ${conv.name}` : S.convTitle(conv)}</p>
        </div>
        <button class="icon" onClick={onClose} aria-label="Close thread">
          ✕
        </button>
      </header>
      <div class="msgs" ref={list}>
        <MsgItem conv={conv} m={parent} editing={editing === parent.id} setEditing={setEditing} />
        <div class="day" role="separator">
          <span>
            {replies.length} {replies.length === 1 ? "reply" : "replies"}
          </span>
        </div>
        {replies.map((r) => (
          <MsgItem key={r.id} conv={conv} m={r} editing={editing === r.id} setEditing={setEditing} />
        ))}
      </div>
      {S.myRole.value === "reader" ? (
        <p class="composer muted small">You're read-only in this app.</p>
      ) : (
        !parent.pending && <Composer conv={`${conv.id}~${parent.id}`} attachConv={conv.id} members={conv.members} group={conv.kind === "group"} onSend={(t, c) => S.post(conv.id, t, parent.id, c)} onAsk={askHere(conv) ? (t) => S.askClaude(conv.id, t, parent.id) : undefined} />
      )}
    </aside>
  );
}

function cardIcon(k: CardKind): string {
  return k === "chat" || k === "private-chat" ? "💬" : k === "doc" ? "📝" : k === "project" ? "📁" : k === "artifact" ? "🧩" : "🔗";
}

function CardForm({
  url,
  start,
  open,
  onOpen,
  onSkip,
  onDone,
}: {
  url: string;
  start: LinkCard | null;
  open: boolean;
  onOpen: () => void;
  onSkip: (url: string) => void;
  onDone: (c: LinkCard) => void;
}) {
  const found = classifyLink(url);
  const [kind, setKind] = useState<CardKind>(start?.kind ?? (found?.kind as CardKind) ?? "other");
  const [title, setTitle] = useState(start?.title ?? "");
  const [desc, setDesc] = useState(start?.desc ?? "");
  const [paste, setPaste] = useState("");
  const [busy, setBusy] = useState<"" | "working" | string>("");
  if (!found) return null;
  if (!open)
    return (
      <div class="card-chip">
        <span class="grow">{cardIcon(found.kind as CardKind)} {found.label} link. Add a card so people know what it is?</span>
        <button class="link small" onClick={onOpen}>
          Add a card
        </button>
        <button class="link small" onClick={() => onSkip(url)}>
          No thanks
        </button>
      </div>
    );
  const sample = S.platform()?.caps.sample;
  const summarize = async () => {
    if (!sample || !paste.trim()) return;
    setBusy("working");
    try {
      const r = await sample(
        `Summarize the following text in at most two short sentences for a chat link card. Reply with the summary only.\n\n<text>\n${paste.slice(0, 20000)}\n</text>`,
        { modelTier: "quick", cache: false },
      );
      setDesc(r.text.trim().slice(0, 300));
      setBusy("");
    } catch (e) {
      setBusy(`Couldn't summarize (${(e as { code?: string })?.code ?? "error"}).`);
    }
  };
  return (
    <form
      class="card-form"
      onSubmit={(e) => {
        e.preventDefault();
        onDone({ url, kind, title: title.trim().slice(0, 120), desc: desc.trim().slice(0, 300) });
      }}
    >
      <div class="row">
        <label>
          Kind{" "}
          <select value={kind} onChange={(e) => setKind((e.target as HTMLSelectElement).value as CardKind)}>
            {found.kind === "artifact" ? (
              <>
                <option value="artifact">Artifact</option>
                <option value="doc">Claude Doc</option>
              </>
            ) : (
              <option value={found.kind}>{CARD_KINDS[found.kind as CardKind]}</option>
            )}
          </select>
        </label>
        <span class="muted small grow card-url">{url}</span>
      </div>
      <input placeholder="Title" maxLength={120} value={title} onInput={(e) => setTitle((e.target as HTMLInputElement).value)} aria-label="Card title" />
      <input placeholder="One-line description" maxLength={300} value={desc} onInput={(e) => setDesc((e.target as HTMLInputElement).value)} aria-label="Card description" />
      {sample && (
        <details>
          <summary class="small">Summarize text from the chat</summary>
          <textarea rows={3} placeholder="Paste text from the chat or page here" value={paste} onInput={(e) => setPaste((e.target as HTMLTextAreaElement).value)} aria-label="Text to summarize" />
          <button type="button" onClick={() => void summarize()} disabled={!paste.trim() || busy === "working"}>
            {busy === "working" ? "Summarizing…" : "Summarize"}
          </button>
          {busy && busy !== "working" && <span class="error small"> {busy}</span>}
        </details>
      )}
      <div class="row">
        <span class="grow" />
        <button type="button" onClick={() => onSkip(url)}>
          No card
        </button>
        <button class="primary" type="submit">
          Use card
        </button>
      </div>
    </form>
  );
}

function LinkCardView({ c, by, t }: { c: LinkCard; by: string; t: number }) {
  return (
    <div class="link-card">
      <div class="link-card-head">
        <span aria-hidden="true">{cardIcon(c.kind)}</span>
        <span class="muted small">{CARD_KINDS[c.kind]}</span>
      </div>
      {c.title && <strong>{c.title}</strong>}
      {c.desc && <p>{c.desc}</p>}
      <p class="muted small">
        Shared by {S.nameOf(by)} · {dayLabel(t)}
      </p>
      <a href={c.url} target="_blank" rel="noopener noreferrer">
        Open in Claude
      </a>
      {c.kind === "chat" ? (
        <p class="muted small">Shared chats are snapshots; anyone with the link and access in Claude can open it.</p>
      ) : by === S.me.value?.uid ? (
        <p class="muted small">Only people you add in Claude's Share dialog (Share → invite) can open it.</p>
      ) : (
        <p class="muted small">If it doesn't open, ask {S.nameOf(by)} to add you in Claude's Share dialog.</p>
      )}
    </div>
  );
}

/**
 * Talk to Claude by voice. Claude's own speech-to-text hears you (dictation) and
 * its voice answers (tts); a pause after you speak sends what you said. Each turn
 * is an ordinary message in the chat and Claude's ordinary one reply. Where the
 * view has no voice, the answer is only shown.
 */
function Talk({ conv, onEnd }: { conv: Conv; onEnd: () => void }) {
  const d = S.dictation();
  const t = S.tts();
  const [phase, setPhase] = useState<"idle" | "listening" | "thinking" | "speaking">("idle");
  const [partial, setPartial] = useState("");
  const [heard, setHeard] = useState("");
  const [note, setNote] = useState("");
  const st = useRef({ heard: "", phase: "idle", timer: 0 as unknown as ReturnType<typeof setTimeout>, alive: true });
  const go = (p: "idle" | "listening" | "thinking" | "speaking") => {
    st.current.phase = p;
    setPhase(p);
  };
  const listen = (fromClick: boolean) => {
    if (!d || !st.current.alive) return;
    setNote("");
    d.start().then(
      () => go("listening"),
      (e: { code?: string }) => {
        go("idle");
        // Starting by itself after an answer may be refused; a tap always works.
        setNote(e?.code === "not_granted" ? "The microphone isn't allowed for this page. You can allow it in the page's Permissions menu." : fromClick ? "Couldn't start listening. Try again." : "Tap the microphone to speak again.");
      },
    );
  };
  const send = async () => {
    clearTimeout(st.current.timer);
    const said = st.current.heard.trim();
    if (!said || st.current.phase === "thinking") return;
    st.current.heard = "";
    setHeard("");
    setPartial("");
    go("thinking");
    await d?.stop().catch(() => {});
    const answer = await S.voiceAsk(conv.id, said);
    if (!st.current.alive) return;
    if (!answer) {
      go("idle");
      return setNote("Claude didn't answer. Tap the microphone to try again.");
    }
    if (t) {
      go("speaking");
      await t.speak(speakable(answer)).catch((e: { code?: string }) => {
        if (e?.code === "not_granted") setNote("Reading aloud is turned off for this page; the answer is in the chat.");
      });
      if (!st.current.alive) return;
    }
    listen(false);
  };
  useEffect(() => {
    if (!d) return;
    const cur = st.current;
    cur.alive = true;
    const u1 = d.onPartial((e) => cur.phase === "listening" && setPartial(e.text));
    const u2 = d.onFinal((e) => {
      if (cur.phase !== "listening" || !e.text.trim()) return;
      cur.heard = `${cur.heard} ${e.text.trim()}`.trim();
      setHeard(cur.heard);
      setPartial("");
      // A short pause after a phrase means you're done: send it.
      clearTimeout(cur.timer);
      cur.timer = setTimeout(() => void send(), 1800);
    });
    const u3 = d.onState((e) => {
      if (e.state === "idle" && cur.phase === "listening") {
        if (cur.heard.trim()) void send();
        else go("idle");
      }
    });
    return () => {
      cur.alive = false;
      clearTimeout(cur.timer);
      u1();
      u2();
      u3();
      void d.stop().catch(() => {});
      void Promise.resolve(t?.stop()).catch(() => {});
    };
  }, [d]);
  if (!d) return null;
  return (
    <div class={`talk ${phase}`} role="group" aria-label="Talking to Claude">
      <button
        class={`talk-mic ${phase === "listening" ? "on" : ""}`}
        aria-pressed={phase === "listening"}
        disabled={phase === "thinking"}
        title={phase === "listening" ? "Stop listening" : phase === "speaking" ? "Stop Claude and speak" : "Speak to Claude"}
        onClick={() => {
          if (phase === "listening") {
            if (st.current.heard.trim()) void send();
            else void d.stop().catch(() => {});
          } else {
            if (phase === "speaking") void Promise.resolve(t?.stop()).catch(() => {});
            listen(true);
          }
        }}
      >
        {phase === "listening" ? "■" : "🎙"}
      </button>
      <div class="talk-text">
        <strong>
          {phase === "listening" ? "Listening…" : phase === "thinking" ? "✨ Claude is thinking…" : phase === "speaking" ? "✨ Claude is speaking…" : "Tap the microphone and speak to Claude"}
        </strong>
        {(heard || partial) && <span class="small">{`${heard} ${partial}`.trim()}</span>}
        {note && <span class="small warn-text">{note}</span>}
        {!t && <span class="small muted">Claude's voice isn't available in this view, so answers are shown in the chat.</span>}
      </div>
      {phase === "listening" && heard && (
        <button class="primary" onClick={() => void send()}>
          Send
        </button>
      )}
      <button onClick={onEnd}>End</button>
    </div>
  );
}

/** Sending, sent, delivered or read: a mark on your own messages. */
function Tick({ conv, m }: { conv: Conv; m: S.ViewMsg }) {
  if (m.failed) return null;
  if (m.pending)
    return (
      <span class="tick wait" title="Sending: not saved yet" aria-label="Sending">
        🕓
      </span>
    );
  const r = S.receiptOf(conv.id, m);
  if (!r) return null;
  const names = (us: string[]) => us.map((u) => S.nameOf(u)).join(", ");
  const dm = conv.kind === "dm";
  const title =
    r.state === "read"
      ? dm ? "Read" : `Read by everyone: ${names(r.read)}`
      : r.state === "delivered"
        ? dm ? "Delivered: on their device, not read yet" : [`Delivered to everyone`, r.read.length ? `read by ${names(r.read)}` : ""].filter(Boolean).join("; ")
        : dm ? "Sent: saved, not on their device yet" : ["Sent", r.read.length ? `read by ${names(r.read)}` : "", r.got.length ? `delivered to ${names(r.got)}` : "", `not yet: ${names(r.not)}`].filter(Boolean).join("; ");
  return (
    <span class={`tick ${r.state}`} title={title} aria-label={r.state === "read" ? "Read" : r.state === "delivered" ? "Delivered" : "Sent"}>
      {r.state === "sent" ? "✓" : "✓✓"}
    </span>
  );
}

/** Show the Ask Claude button: Claude was added to this chat (your own Claude chat asks on every message anyway). */
function askHere(conv: Conv): boolean {
  return !!conv.claude && !S.isSoloClaude(conv.id) && S.canAsk() && S.myRole.value !== "reader";
}

function Composer({
  conv,
  attachConv,
  members = [],
  group = false,
  initial = "",
  onSend,
  onAsk,
  onCancel,
}: {
  conv: string;
  attachConv?: string;
  members?: string[];
  group?: boolean;
  initial?: string;
  onSend: (t: string, card?: LinkCard) => void;
  /** Send this text as a question for Claude, who answers it with one message. */
  onAsk?: (t: string) => void;
  onCancel?: () => void;
}) {
  const [card, setCard] = useState<LinkCard | null>(null);
  const [cardOpen, setCardOpen] = useState(false);
  const [skipped, setSkipped] = useState<string[]>([]);
  const draftKey = `cm.draft.${conv}`;
  const uid = S.me.value?.uid;
  const people: Who[] = members.filter((u) => u !== uid).map((u) => ({ uid: u, name: S.nameOf(u) }));
  const [caret, setCaret] = useState(0);
  const [pick, setPick] = useState(0);
  const [hide, setHide] = useState(false);
  const [text, setText] = useState(() => {
    if (initial) return fromTokens(initial, S.nameOf);
    try {
      return localStorage.getItem(draftKey) ?? "";
    } catch {
      return "";
    }
  });
  const ta = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 200) + "px";
  }, [text]);
  const save = (v: string) => {
    if (initial) return;
    try {
      if (v) localStorage.setItem(draftKey, v);
      else localStorage.removeItem(draftKey);
    } catch {
      /* ignore */
    }
  };
  const send = () => {
    if (!text.trim()) return;
    const t = toTokens(text, people, group);
    onSend(t, card && t.includes(card.url) ? card : undefined);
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
  // A Claude link in the text offers a card (the page itself can't be fetched).
  const claudeLink = initial ? undefined : findLinks(text).find((u) => classifyLink(u) && !skipped.includes(u));
  // The @-list: people in this conversation whose name starts with what's typed.
  const query = activeQuery(text, caret);
  const options: Who[] = query && !hide
    ? [
        ...people.filter((p) => p.name.toLowerCase().startsWith(query.q.toLowerCase())),
        ...(group && "everyone".startsWith(query.q.toLowerCase()) ? [{ uid: "all", name: "everyone" }] : []),
        ...(!initial && S.canAsk() && "claude".startsWith(query.q.toLowerCase()) ? [{ uid: "claude", name: "Claude" }] : []),
      ].slice(0, 8)
    : [];
  const choose = (w: Who) => {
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
  return (
    <div class={`composer ${initial ? "editing" : ""}`}>
      {!initial && (cardOpen || (claudeLink && card?.url !== claudeLink)) && (
        <CardForm
          key={card?.url ?? claudeLink}
          url={card?.url ?? claudeLink!}
          start={card}
          open={cardOpen}
          onOpen={() => setCardOpen(true)}
          onSkip={(u) => {
            setSkipped([...skipped, u]);
            setCard(null);
            setCardOpen(false);
          }}
          onDone={(c) => {
            setCard(c);
            setCardOpen(false);
          }}
        />
      )}
      {!initial && card && !cardOpen && text.includes(card.url) && (
        <div class="card-chip">
          <span class="grow">
            {cardIcon(card.kind)} Card: {card.title || CARD_KINDS[card.kind]}
          </span>
          <button class="link small" onClick={() => setCardOpen(true)}>
            Edit
          </button>
          <button class="icon" aria-label="Remove card" onClick={() => setCard(null)}>
            ✕
          </button>
        </div>
      )}
      {!initial && S.canAsk() && callsClaude(text) && (
        <p class="ask-hint small">
          ✨ Claude will reply once, reading only the last {ASK_RECENT} messages {attachConv ? "of this thread" : "here"}. It uses your Claude usage.
          {S.encrypts(attachConv ?? conv) && " This sends those messages' text to Claude, outside this chat's encryption."}
        </p>
      )}
      {options.length > 0 && (
        <ul class="mention-list" role="listbox" aria-label="Mention someone">
          {options.map((w, k) => (
            <li key={w.uid} role="option" aria-selected={k === pick}>
              <button
                class={k === pick ? "on" : ""}
                onMouseDown={(e) => {
                  e.preventDefault();
                  choose(w);
                }}
              >
                @{w.name}
                {w.uid === "all" && <span class="muted small"> notify the whole group</span>}
                {w.uid === "claude" && <span class="muted small"> one reply from Claude, using your Claude usage</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      <textarea
        ref={ta}
        rows={1}
        maxLength={MAX_TEXT}
        value={text}
        placeholder={initial ? "" : "Write a message. Markdown works: **bold**, *italic*, `code`."}
        aria-label="Message"
        autoFocus={!!initial}
        onInput={(e) => {
          const el = e.target as HTMLTextAreaElement;
          const v = el.value;
          setCaret(el.selectionStart ?? v.length);
          setPick(0);
          setHide(false);
          setText(v);
          save(v);
          if (!initial && v) S.typing(attachConv ?? conv);
        }}
        onKeyUp={(e) => {
          if (e.key.startsWith("Arrow") && options.length === 0) setCaret((e.target as HTMLTextAreaElement).selectionStart ?? 0);
        }}
        onClick={(e) => setCaret((e.target as HTMLTextAreaElement).selectionStart ?? 0)}
        onKeyDown={(e) => {
          if (options.length > 0 && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
            e.preventDefault();
            setPick((pick + (e.key === "ArrowDown" ? 1 : options.length - 1)) % options.length);
            return;
          }
          if (options.length > 0 && (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey))) {
            e.preventDefault();
            choose(options[Math.min(pick, options.length - 1)]!);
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
        }}
      />
      <EmojiMenu
        onPick={(e) => {
          const el = ta.current;
          const at = el ? [el.selectionStart ?? text.length, el.selectionEnd ?? text.length] : [text.length, text.length];
          const v = (text.slice(0, at[0]) + e + text.slice(at[1])).slice(0, MAX_TEXT);
          const pos = Math.min(at[0]! + e.length, v.length);
          setText(v);
          save(v);
          setCaret(pos);
          requestAnimationFrame(() => {
            el?.focus();
            el?.setSelectionRange(pos, pos);
          });
        }}
      />
      {!initial && !attachConv && <Attach conv={conv} />}
      {!initial && <Dictate onText={(t) => setText((cur) => { const v = cur ? `${cur.replace(/\s+$/, "")} ${t}` : t; save(v); return v; })} />}
      {onCancel && <button onClick={onCancel}>Cancel</button>}
      {onAsk && (
        <button
          class="ask-btn"
          onClick={ask}
          disabled={!text.trim()}
          title="Send this as a question for Claude. Everyone sees it, and Claude answers with one message, reading the last few messages. It uses your Claude usage."
        >
          ✨ Ask Claude
        </button>
      )}
      <button class="primary" onClick={send} disabled={!text.trim()}>
        {initial ? "Save" : "Send"}
      </button>
    </div>
  );
}

const EMOJI: [string, string[]][] = [
  ["Faces", ["😀", "😄", "😁", "😂", "🤣", "😊", "🙂", "😉", "😍", "😘", "😎", "🤔", "😐", "🙄", "😅", "😬", "😴", "😮", "😢", "😭", "😡", "🤯", "🥳", "🤗"]],
  ["Hands", ["👍", "👎", "👌", "🙏", "👏", "🙌", "💪", "👋", "🤝", "✌️", "🤞", "👀"]],
  ["Signs", ["❤️", "🔥", "🎉", "✨", "⭐", "✅", "❌", "❗", "❓", "💡", "⏰", "📌", "🚀", "💯", "☕", "🍕"]],
];

/** A small emoji menu for the message box. The emoji goes in where the cursor is. */
function EmojiMenu({ onPick }: { onPick: (e: string) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => !box.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  return (
    <span class="emoji-wrap" ref={box}>
      <button class="icon" title="Emoji" aria-label="Emoji" aria-expanded={open} onClick={() => setOpen(!open)}>
        😊
      </button>
      {open && (
        <div class="emoji-menu" role="dialog" aria-label="Emoji">
          {EMOJI.map(([name, list]) => (
            <div key={name}>
              <div class="menu-head">{name}</div>
              <div class="emoji-grid">
                {list.map((e) => (
                  <button key={e} aria-label={e} onClick={() => onPick(e)}>
                    {e}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </span>
  );
}

/** Speech to text through Claude's dictation, where this view offers it. */
function Attach({ conv }: { conv: string }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button class="icon" title="Share a file" aria-label="Share a file" onClick={() => input.current?.click()}>
        📎
      </button>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          const el = e.target as HTMLInputElement;
          for (const f of Array.from(el.files ?? [])) void F.sendFile(conv, f);
          el.value = "";
        }}
      />
    </>
  );
}

function Uploads({ conv }: { conv: string }) {
  const list = Object.values(F.uploads.value).filter((u) => u.conv === conv);
  if (list.length === 0) return null;
  return (
    <ul class="uploads">
      {list.map((u) => (
        <li key={u.id}>
          <span class="grow">
            📎 {u.name} · {F.fmtSize(u.size)}
          </span>
          {u.err ? (
            <span class="error small">{u.err}</span>
          ) : u.waiting ? (
            <span class="muted small">Waiting for the owner's app…</span>
          ) : (
            <progress max={u.size || 1} value={u.done} />
          )}
          {(u.err || u.done < u.size) && (
            <button class="icon" aria-label="Cancel" onClick={() => F.dismissUpload(u.id)}>
              ×
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

function Attachment({ f }: { f: FileRef }) {
  const [src, setSrc] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const preview = F.isPreviewable(f);
  useEffect(() => {
    if (!preview) return;
    let url: string | null = null;
    let live = true;
    F.loadFile(f).then(
      (b) => {
        if (!live) return;
        url = URL.createObjectURL(b);
        setSrc(url);
      },
      () => live && setMsg(f.asset ? "Couldn't load the picture: Claude didn't serve it to you (it may keep its file storage for the owner's organization)." : "Couldn't load the picture."),
    );
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [f.id]);
  const save = async () => {
    setBusy(true);
    setMsg("");
    try {
      setMsg(await F.download(f));
    } catch {
      setMsg(f.asset ? "Couldn't load the file: Claude didn't serve it to you (it may keep its file storage for the owner's organization). Ask an admin to check Admin, Files." : "Couldn't load the file.");
    }
    setBusy(false);
  };
  if (preview && src)
    // A picture stands alone: no box, just the picture and one small line under it.
    return (
      <div class="attach">
        <button class="file-open" title="Open bigger" aria-label={`Open ${f.name} bigger`} onClick={() => openPicture(f)}>
          <img class="file-img" src={src} alt={f.name} />
        </button>
        <div class="pic-line">
          <span class="file-name" title={f.name}>
            {f.name}
          </span>
          <span>· {F.fmtSize(f.size)} ·</span>
          <button class="pic-dl" onClick={save} disabled={busy}>
            {busy ? "Loading…" : "Download"}
          </button>
        </div>
        {msg && <span class="error small">{msg}</span>}
      </div>
    );
  return (
    <div class="attach">
      <div class="file-row">
        <span class="file-name" title={f.name}>
          📄 {f.name}
        </span>
        <span class="muted small">{F.fmtSize(f.size)}</span>
        <button onClick={save} disabled={busy}>
          {busy ? "Loading…" : "Download"}
        </button>
      </div>
      {msg && <span class="error small">{msg}</span>}
    </div>
  );
}

function Dictate({ onText }: { onText: (t: string) => void }) {
  const d = S.dictation();
  const [state, setState] = useState("idle");
  const [partial, setPartial] = useState("");
  const [off, setOff] = useState(false);
  const cb = useRef(onText);
  cb.current = onText;
  useEffect(() => {
    if (!d) return;
    const u1 = d.onPartial((e) => setPartial(e.text));
    const u2 = d.onFinal((e) => {
      setPartial("");
      if (e.text.trim()) cb.current(e.text.trim());
    });
    const u3 = d.onState((e) => {
      setState(e.state);
      if (e.state === "idle") setPartial("");
      if (e.reason === "not_granted") setOff(true);
    });
    return () => {
      u1();
      u2();
      u3();
    };
  }, [d]);
  if (!d || off) return null;
  const listening = state !== "idle";
  return (
    <>
      {partial && <span class="partial muted small">{partial}</span>}
      <button
        class={`mic ${listening ? "on" : ""}`}
        aria-pressed={listening}
        title={listening ? "Stop dictation" : "Dictate"}
        aria-label={listening ? "Stop dictation" : "Dictate"}
        onClick={() => {
          if (listening) void d.stop().catch(() => {});
          else
            d.start().catch((e: { code?: string }) => {
              if (e?.code === "not_granted") setOff(true);
            });
        }}
      >
        {listening ? "■" : "\u{1F3A4}"}
      </button>
    </>
  );
}

function Members({ conv, onClose, startDeleting }: { conv: Conv; onClose: () => void; startDeleting?: boolean }) {
  const uid = S.me.value!.uid;
  const [picked, setPicked] = useState<string[]>([]);
  const candidates = Object.keys(S.people.value).filter((u) => !conv.members.includes(u));
  const [deleting, setDeleting] = useState(!!startDeleting);
  const [typed, setTyped] = useState("");
  if (deleting)
    return (
      <Dialog title={`Delete ${conv.name}?`} onClose={onClose}>
        <p>
          This deletes the group <strong>{conv.name}</strong> for everyone in it, with all its messages and the files shared there. It can't be undone.
        </p>
        {S.myRole.value === "admin" && <p class="muted small">To keep a copy, close this and use Admin, Export first.</p>}
        <label class="label">
          Type the group's name to confirm
          <input value={typed} onInput={(e) => setTyped((e.target as HTMLInputElement).value)} placeholder={conv.name} ref={(el) => void (el && document.activeElement !== el && el.focus())} />
        </label>
        <div class="dialog-actions">
          <button onClick={() => (startDeleting ? onClose() : setDeleting(false))}>Cancel</button>
          <span class="grow" />
          <button
            class="danger"
            disabled={typed.trim() !== conv.name.trim()}
            onClick={() => {
              S.deleteGroup(conv.id);
              if (S.current.value === conv.id) S.openConv(null);
              onClose();
            }}
          >
            Delete group and everything in it
          </button>
        </div>
      </Dialog>
    );
  return (
    <Dialog title={`Members of ${conv.name}`} onClose={onClose}>
      <ul class="side-list">
        {conv.members.map((u) => (
          <li key={u} class="member-row">
            <StatusDot uid={u} />
            <span class="grow">
              {S.nameOf(u)}
              {u === uid ? " (you)" : ""}
            </span>
            {S.names.value[u]?.guest && <span class="tag">guest</span>}
            {u !== uid && S.canRemove(conv.id) && (
              <button class="link small" title="Takes them out of this group. New messages get a new key they don't have." onClick={() => S.removeMember(conv.id, u)}>
                Remove
              </button>
            )}
          </li>
        ))}
        {conv.claude && (
          <li class="member-row">
            <span class="ai-dot" aria-hidden="true">✨</span>
            <span class="grow">@Claude</span>
            <span class="muted small">answers only when asked</span>
            {S.myRole.value !== "reader" && (
              <button class="link small" onClick={() => S.setClaude(conv.id, false)}>
                Remove
              </button>
            )}
          </li>
        )}
      </ul>
      {!conv.claude && S.canAsk() && S.myRole.value !== "reader" && (
        <p class="small">
          <button class="link" onClick={() => S.setClaude(conv.id, true)}>
            ✨ Add Claude to this group
          </button>{" "}
          <span class="muted">It stays quiet until someone asks it, and uses the asker's Claude usage.</span>
        </p>
      )}
      {candidates.length > 0 && (
        <>
          <p class="label">Add people</p>
          <PeoplePicker people={candidates} picked={picked} setPicked={setPicked} />
        </>
      )}
      <div class="dialog-actions">
        <button
          class="warn"
          onClick={() => {
            S.leave(conv.id);
            S.openConv(null);
            onClose();
          }}
        >
          Leave group
        </button>
        {S.canDeleteGroup(conv) && (
          <button class="warn" onClick={() => setDeleting(true)}>
            Delete group…
          </button>
        )}
        <span class="grow" />
        <button
          class="primary"
          disabled={picked.length === 0}
          onClick={() => {
            S.addMembers(conv.id, picked);
            setPicked([]);
            onClose();
          }}
        >
          Add
        </button>
      </div>
    </Dialog>
  );
}
