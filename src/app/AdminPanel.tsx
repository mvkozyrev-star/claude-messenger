// The Admin dialog: storage meter, export, retention, audit log.

import { useEffect, useState } from "preact/hooks";
import * as S from "./store";
import { DOC_LIMIT, auditMonth, dayStart, exportMarkdown, measure, readAudit, runRetention, staleBuckets, allBuckets, appendAudit, type AuditEntry, type Storage } from "./admin";
import { assetUsage, fileMode, fmtSize, setFileMode, type FileMode } from "./files";
import { MAX_RELAYS, cleanRelay, relays, setRelays, splitUrls, type Relay } from "./relays";

const isoDay = (t: number) => new Date(t).toISOString().slice(0, 10);

export function AdminPanel() {
  return (
    <div class="admin">
      <StorageMeter />
      <FileStorage />
      <CallRelays />
      <Export />
      {S.me.value?.canStore && <Retention />}
      <AuditLog />
    </div>
  );
}

function StorageMeter() {
  const [st, setSt] = useState<Storage | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    const db = S.adminDb();
    if (!db) return;
    setBusy(true);
    try {
      setSt(await measure(db));
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => void run(), []);
  const pct = st ? Math.min(100, (st.docs / DOC_LIMIT) * 100) : 0;
  return (
    <section>
      <h3>Storage</h3>
      {!st ? (
        <p class="muted small">{busy ? "Counting…" : "Not measured yet."}</p>
      ) : (
        <>
          <div class="meter" role="meter" aria-valuemin={0} aria-valuemax={DOC_LIMIT} aria-valuenow={st.docs} aria-label="Documents used">
            <span style={{ width: `${pct}%` }} class={pct > 80 ? "high" : ""} />
          </div>
          <p class="small">
            <strong>{st.docs.toLocaleString()}</strong> of {DOC_LIMIT.toLocaleString()} documents · about {fmtSize(st.bytes)} ·{" "}
            {st.oldestWeek ? `oldest messages from week ${st.oldestWeek}` : "no messages yet"}
          </p>
          <p class="muted small">
            {Object.entries(st.byCollection)
              .filter(([, n]) => n > 0)
              .map(([c, n]) => `${LABELS[c] ?? c} ${n}`)
              .join(" · ")}
          </p>
        </>
      )}
      <div class="row">
        <button onClick={() => void run()} disabled={busy}>
          {busy ? "Counting…" : "Count again"}
        </button>
      </div>
    </section>
  );
}

const LABELS: Record<string, string> = {
  conv: "chats",
  b: "message pages",
  people: "people",
  pk: "device keys",
  f: "files",
  fc: "file pieces",
  inbox: "waiting shares",
  audit: "audit months",
};

function Export() {
  const all = Object.values(S.convs.value).sort((a, b) => S.convTitle(a).localeCompare(S.convTitle(b)));
  const [pick, setPick] = useState<Set<string>>(new Set(all.map((c) => c.id)));
  const [from, setFrom] = useState(isoDay(Date.now() - 30 * 86_400_000));
  const [to, setTo] = useState(isoDay(Date.now()));
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const dl = S.platform()?.caps.downloads;

  const save = async (fmt: "json" | "md") => {
    const a = dayStart(from);
    const b = dayStart(to);
    if (Number.isNaN(a) || Number.isNaN(b) || b < a) return setMsg("Pick a start date on or before the end date.");
    if (pick.size === 0) return setMsg("Pick at least one chat.");
    setBusy(true);
    setMsg("");
    try {
      const x = await S.exportChats([...pick], a, b + 86_400_000);
      const body = fmt === "json" ? JSON.stringify(x, null, 2) : exportMarkdown(x);
      const name = `claude-messenger-${from}-to-${to}.${fmt}`;
      await dl!.save({ filename: name, data: new Blob([body], { type: fmt === "json" ? "application/json" : "text/markdown" }) });
      setMsg(`Saved ${x.messages.length} message${x.messages.length === 1 ? "" : "s"} as ${name}.`);
    } catch (e) {
      const code = (e as { code?: string })?.code;
      setMsg(code === "declined" ? "" : `Couldn't save (${code ?? "error"}).`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section>
      <h3>Export</h3>
      <ul class="pick-list">
        {all.map((c) => (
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
      <div class="row">
        <label>
          From <input type="date" value={from} onChange={(e) => setFrom((e.target as HTMLInputElement).value)} />
        </label>
        <label>
          to <input type="date" value={to} onChange={(e) => setTo((e.target as HTMLInputElement).value)} />
        </label>
      </div>
      {dl ? (
        <div class="row">
          <button disabled={busy} onClick={() => void save("json")}>
            Save as JSON
          </button>
          <button disabled={busy} onClick={() => void save("md")}>
            Save as Markdown
          </button>
        </div>
      ) : (
        <p class="muted small">Saving files isn't available in this view.</p>
      )}
      <p class="muted small">Dates are whole days in UTC. Encrypted direct messages are included only where this device can read them.</p>
      {msg && <p class="small">{msg}</p>}
    </section>
  );
}

function FileStorage() {
  const [use, setUse] = useState<{ files: number; bytes: number; maxFiles: number; maxBytes: number } | null>(null);
  const [msg, setMsg] = useState("");
  useEffect(() => {
    void assetUsage().then(setUse);
  }, []);
  const can = !!S.me.value?.canStore;
  const pick = (m: FileMode) => void setFileMode(m).then(setMsg);
  return (
    <section>
      <h3>Files</h3>
      <p class="muted small">
        New files go to Claude&apos;s file storage for this artifact, not its database, where Claude allows it. Claude may not serve those files to guests
        from outside your organization, so by default a chat with such a guest keeps its files in the database. Files already shared stay where they are.
      </p>
      <div class="row">
        {(
          [
            ["auto", "File storage, database for chats with outside guests"],
            ["assets", "Always file storage"],
            ["db", "Always the database"],
          ] as [FileMode, string][]
        ).map(([m, label]) => (
          <label key={m} class="small">
            <input type="radio" name="filemode" checked={fileMode.value === m} disabled={!can} onChange={() => pick(m)} /> {label}
          </label>
        ))}
      </div>
      {fileMode.value === "assets" && (
        <p class="small warn-text">Check with one guest that they can open a new file. If they can&apos;t, switch back.</p>
      )}
      {!can && <p class="muted small">Only the owner or an Editor can change this.</p>}
      {use && (
        <p class="muted small">
          File storage: {use.files} of {use.maxFiles} files, {fmtSize(use.bytes)} of {fmtSize(use.maxBytes)}.
        </p>
      )}
      {msg && <p class="small">{msg}</p>}
    </section>
  );
}

/** TURN relays for calls on strict networks. Only names and hosts are shown here, never the passwords. */
function CallRelays() {
  const can = !!S.me.value?.canStore;
  const [kind, setKind] = useState<"fixed" | "url">("fixed");
  const [name, setName] = useState("");
  const [urls, setUrls] = useState("");
  const [user, setUser] = useState("");
  const [pass, setPass] = useState("");
  const [curl, setCurl] = useState("");
  const [msg, setMsg] = useState("");
  const list = relays.value;
  const val = (f: (v: string) => void) => (e: Event) => f((e.target as HTMLInputElement).value);
  const host = (r: Relay) => {
    try {
      return r.credentialsUrl ? new URL(r.credentialsUrl).host : (r.urls?.[0] ?? "").replace(/^turns?:/, "").replace(/\?.*$/, "");
    } catch {
      return "";
    }
  };
  const add = async () => {
    const r = cleanRelay(kind === "url" ? { name: name.trim(), credentialsUrl: curl.trim() } : { name: name.trim(), urls: splitUrls(urls), username: user.trim(), credential: pass });
    if (!r)
      return setMsg(
        kind === "url"
          ? "Check the name and the address: it must start with https://."
          : "Check the name, the addresses (each starts with turn: or turns:), the user name and the password.",
      );
    const err = await setRelays([...list.filter((x) => x.name !== r.name), r]);
    setMsg(err || `Saved ${r.name}. New calls use it.`);
    if (!err) {
      setName("");
      setUrls("");
      setUser("");
      setPass("");
      setCurl("");
    }
  };
  const remove = async (n: string) => setMsg((await setRelays(list.filter((x) => x.name !== n))) || `Removed ${n}.`);
  return (
    <section>
      <h3>Call relays</h3>
      <p class="muted small">
        On strict networks (some offices, hotels, mobile carriers) a call needs a relay (TURN) server. Add up to {MAX_RELAYS}. Each call tests them, uses the
        fastest, and moves to the next one when a connection gets slow. Anyone who can open RoomTalk can read what you enter here, because their browser
        needs it to use the relay. So use free plans with no card on file, and remove a relay here if its password gets out.
      </p>
      {list.length > 0 ? (
        <ul class="small">
          {list.map((r) => (
            <li key={r.name}>
              <strong>{r.name}</strong> <span class="muted">{host(r)}</span>{" "}
              {can && (
                <button class="link small" onClick={() => void remove(r.name)}>
                  Remove
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p class="small">No relays yet. Calls connect directly, which fails on some networks.</p>
      )}
      {can ? (
        list.length < MAX_RELAYS && (
          <div class="menu-form">
            <label class="small">
              Name <input value={name} maxLength={40} placeholder="Metered" onInput={val(setName)} />
            </label>
            <div class="row">
              <label class="small">
                <input type="radio" name="relaykind" checked={kind === "fixed"} onChange={() => setKind("fixed")} /> User name and password
              </label>
              <label class="small">
                <input type="radio" name="relaykind" checked={kind === "url"} onChange={() => setKind("url")} /> Credentials address
              </label>
            </div>
            {kind === "fixed" ? (
              <>
                <label class="small">
                  Addresses (turn: or turns:, separated by spaces)
                  <input value={urls} placeholder="turn:global.relay.metered.ca:80 turns:global.relay.metered.ca:443?transport=tcp" onInput={val(setUrls)} />
                </label>
                <label class="small">
                  User name <input value={user} autoComplete="off" onInput={val(setUser)} />
                </label>
                <label class="small">
                  Password <input type="password" value={pass} autoComplete="new-password" onInput={val(setPass)} />
                </label>
              </>
            ) : (
              <label class="small">
                Address (https://, gives out short-lived passwords)
                <input value={curl} placeholder="https://yourapp.metered.live/api/v1/turn/credentials?apiKey=..." onInput={val(setCurl)} />
              </label>
            )}
            <div class="menu-row">
              <button onClick={() => void add()}>Save relay</button>
            </div>
          </div>
        )
      ) : (
        <p class="muted small">Only the owner or an Editor can change this.</p>
      )}
      {msg && <p class="small">{msg}</p>}
    </section>
  );
}

function Retention() {
  const [days, setDays] = useState(180);
  const [preview, setPreview] = useState<number | null>(null);
  const [typed, setTyped] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const phrase = `delete older than ${days} days`;
  const ok = Number.isInteger(days) && days >= 7;

  const check = async () => {
    const db = S.adminDb();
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
  useEffect(() => {
    setPreview(null);
    setTyped("");
  }, [days]);

  const run = async () => {
    const db = S.adminDb();
    if (!db || typed.trim() !== phrase) return;
    setBusy(true);
    try {
      const r = await runRetention(db, days, Date.now(), S.platform()?.caps.assets);
      await appendAudit(db, { t: Date.now(), by: S.me.value!.uid, what: "retention", detail: `${days} days: ${r.buckets} message pages, ${r.files} files` }).catch(() => {});
      setMsg(`Done: removed ${r.buckets} message page${r.buckets === 1 ? "" : "s"} and ${r.files} file${r.files === 1 ? "" : "s"}.`);
      setTyped("");
      setPreview(null);
    } catch (e) {
      setMsg(`Stopped: ${(e as { code?: string })?.code ?? "error"}. Nothing newer than ${days} days was touched.`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section>
      <h3>Retention</h3>
      <p class="muted small">Deletes every message page whose newest message is older than this, and files only those messages used. Newer messages are never touched. This can't be undone.</p>
      <div class="row">
        <label>
          Older than <input type="number" min={7} max={3650} value={days} onInput={(e) => setDays(Number((e.target as HTMLInputElement).value))} /> days
        </label>
        <button disabled={busy || !ok} onClick={() => void check()}>
          Check
        </button>
      </div>
      {!ok && <p class="small warn-text">At least 7 days.</p>}
      {preview !== null &&
        (preview === 0 ? (
          <p class="small">Nothing is that old.</p>
        ) : (
          <div class="confirm-box">
            <p class="small">
              This removes <strong>{preview}</strong> message{preview === 1 ? "" : "s"}. To go ahead, type <code>{phrase}</code>.
            </p>
            <div class="row">
              <input type="text" aria-label="Confirmation" value={typed} onInput={(e) => setTyped((e.target as HTMLInputElement).value)} />
              <button class="danger" disabled={busy || typed.trim() !== phrase} onClick={() => void run()}>
                Delete
              </button>
            </div>
          </div>
        ))}
      {msg && <p class="small">{msg}</p>}
    </section>
  );
}

function AuditLog() {
  const [rows, setRows] = useState<AuditEntry[] | null>(null);
  useEffect(() => {
    const db = S.adminDb();
    if (!db) return;
    const now = Date.now();
    const months = [auditMonth(now), auditMonth(now - 32 * 86_400_000)];
    void readAudit(db, [...new Set(months)]).then(setRows, () => setRows([]));
  }, []);
  return (
    <section>
      <h3>Moderation log</h3>
      {!rows ? (
        <p class="muted small">Loading…</p>
      ) : rows.length === 0 ? (
        <p class="muted small">Nothing in the last two months.</p>
      ) : (
        <ul class="audit-list small">
          {rows.slice(0, 100).map((e, i) => (
            <li key={i}>
              <span class="muted">{new Date(e.t).toLocaleString([], { dateStyle: "short", timeStyle: "short" })}</span> {S.nameOf(e.by)}{" "}
              {e.what === "delete"
                ? `removed a message by ${S.nameOf(e.of ?? "")}${e.conv && S.convs.value[e.conv] ? ` in ${S.convTitle(S.convs.value[e.conv]!)}` : ""}`
                : e.what === "role"
                  ? `set ${S.nameOf(e.of ?? "")} to ${String(e.detail ?? "")}`
                  : e.what === "group"
                    ? `deleted the group ${String(e.detail ?? "")}`
                    : e.what === "remove"
                      ? `took ${S.nameOf(e.of ?? "")} out of ${e.conv && S.convs.value[e.conv] ? S.convTitle(S.convs.value[e.conv]!) : "a group"}`
                    : e.what === "rename"
                      ? `renamed the group ${String(e.detail ?? "")}`
                    : e.what === "name"
                      ? `set a name for ${S.givenName(e.of ?? "") || "someone"}: ${String(e.detail ?? "") || "(cleared)"}`
                      : `ran retention (${String(e.detail ?? "")})`}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
