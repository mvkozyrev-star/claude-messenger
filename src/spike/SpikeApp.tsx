import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { signal } from "@preact/signals";
import type { Platform } from "../platform/platform";
import type { DocSnap } from "../platform/runtime";
import type { Level } from "../platform/manifest";
import { boot, type RuntimeKind } from "../platform/boot";
import { CHECKS, ensureKeys, guardFile, paddedPdf, probeDbSize, type Ctx, type Result, type Status } from "./checks";
import { classifyLink } from "../domain/links";
import { open, type Sealed } from "../domain/dmcrypto";
import { Relay } from "./Relay";

interface Me {
  uid: string;
  level: Level;
}

const results = signal<Record<string, Result>>({});
const extras = signal<Record<string, unknown>>({});

const STATUS_LABEL: Record<Status, string> = {
  idle: "Not run",
  running: "Running",
  pass: "Pass",
  fail: "Fail",
  partial: "Partial",
  manual: "Needs setup",
};

function useNames(p: Platform | null, ids: string[]): Record<string, string> {
  const [names, setNames] = useState<Record<string, string>>({});
  const key = ids.slice().sort().join(",");
  useEffect(() => {
    if (!p || ids.length === 0) return;
    let live = true;
    p.identity.profiles(ids).then((ps) => live && setNames(Object.fromEntries(Object.entries(ps).map(([id, v]) => [id, v.name]))));
    return () => {
      live = false;
    };
  }, [p, key]);
  return names;
}

const nameOf = (names: Record<string, string>, id: string | null, meUid?: string) =>
  id && id === meUid ? `${names[id] || "You"} (you)` : (id && names[id]) || "Someone";

export function SpikeApp() {
  const [p, setP] = useState<Platform | null>(null);
  const [kind, setKind] = useState<RuntimeKind | "loading">("loading");
  const [me, setMe] = useState<Me | null>(null);
  const [slow, setSlow] = useState(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 10000);
    boot().then(async ({ platform, kind }) => {
      clearTimeout(t);
      setKind(kind);
      setP(platform);
      if (!platform) return;
      const u = platform.caps.user;
      const uid = await platform.identity.me();
      if (!uid || !u) return;
      const [owner, edit, can] = await Promise.all([u.isOwner(), u.canEdit(), u.can("data.write")]);
      const level: Level = owner ? "owner" : edit ? "admin" : can ? "admin" : "interact";
      setMe({ uid, level });
      const db = platform.caps.db;
      if (!db) return;
      // First open: record membership (SPEC 6.1). Names are never stored.
      const doc = db.doc(`members/${uid}`);
      const cur = await doc.get().catch(() => null);
      const prev = (cur?.data() ?? {}) as { joinedAt?: number };
      await doc.set({ ...prev, joinedAt: prev.joinedAt ?? Date.now(), lastSeenAt: Date.now() }).catch(() => {});
      const mine = await db.doc(`spike/${uid}`).get().catch(() => null);
      const body = mine?.data() as { results?: Record<string, Result> } | undefined;
      if (body?.results) results.value = body.results;
      if (body) extras.value = Object.fromEntries(Object.entries(body).filter(([k]) => k !== "results"));
    });
    return () => clearTimeout(t);
  }, []);

  const persist = () => {
    if (!p?.caps.db || !me) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      void p.caps.db!.doc(`spike/${me.uid}`).set({ ...extras.value, at: Date.now(), level: me.level, results: results.value }).catch(() => {});
    }, 800);
  };

  const ctx: Ctx | null = useMemo(
    () =>
      p && me
        ? {
            p,
            uid: me.uid,
            level: me.level,
            remember: (patch) => {
              extras.value = { ...extras.value, ...patch };
            },
          }
        : null,
    [p, me],
  );

  const run = async (id: string) => {
    const check = CHECKS.find((c) => c.id === id);
    if (!check?.run || !ctx) return;
    results.value = { ...results.value, [id]: { status: "running", evidence: "", at: Date.now() } };
    let r: Omit<Result, "at">;
    try {
      r = await check.run(ctx);
    } catch (e) {
      r = { status: "fail", evidence: `threw: ${(e as Error)?.message ?? String(e)}` };
    }
    results.value = { ...results.value, [id]: { ...r, at: Date.now() } };
    persist();
  };

  const runAll = async () => {
    for (const c of CHECKS) if (c.run && c.id !== "downloads" && c.id !== "sample" && c.id !== "desktop") await run(c.id);
  };

  const record = (id: string, r: Omit<Result, "at">) => {
    results.value = { ...results.value, [id]: { ...r, at: Date.now() } };
    persist();
  };

  if (kind === "loading") {
    return (
      <main class="shell">
        <p class="muted">{slow ? "Can't reach the workspace yet. Check your connection; this page keeps trying." : "Connecting to the workspace…"}</p>
      </main>
    );
  }
  if (kind === "none" || !p) {
    return (
      <main class="shell">
        <h1>RoomTalk</h1>
        <p>Open this page inside Claude. It needs the artifact runtime to store messages.</p>
      </main>
    );
  }

  return (
    <main class="shell">
      <header class="top">
        <div>
          <p class="eyebrow">Milestone M0 · platform spikes</p>
          <h1>RoomTalk test bench</h1>
          <p class="lede">
            Each check below exercises one thing the chat app depends on. Run them, then open the page from a second account to finish the
            checks marked “needs a second account”. Results are saved for this artifact so Claude can read them back.
          </p>
        </div>
        <dl class="who">
          <div>
            <dt>Runtime</dt>
            <dd>{kind === "shim" ? "Local shim (localhost)" : "Claude artifact"}</dd>
          </div>
          <div>
            <dt>Your level</dt>
            <dd>{me ? me.level : "no identity"}</dd>
          </div>
          <div>
            <dt>Capabilities</dt>
            <dd class="caps">
              {Object.entries(p.caps).map(([k, v]) => (
                <span key={k} class={`cap ${v ? "on" : "off"}`} title={v ? "available" : "resolved null"}>
                  {k}
                </span>
              ))}
            </dd>
          </div>
        </dl>
      </header>

      <div class="notice" role="note">
        No passwords or network addresses in this workspace, test messages included.
      </div>

      {!me && <div class="banner">This view has no identity, so nothing can be written. You need Contributor access to post.</div>}

      <section class="checks" aria-label="Checks">
        <div class="row-head">
          <h2>Checks</h2>
          <div class="actions">
            <button class="primary" onClick={runAll} disabled={!ctx}>
              Run all automatic checks
            </button>
            <CopyResults />
          </div>
        </div>
        <ol class="list">
          {CHECKS.map((c) => {
            const r = results.value[c.id];
            const st = r?.status ?? "idle";
            return (
              <li key={c.id} class="check">
                <div class="check-head">
                  <span class={`pill ${st}`}>{STATUS_LABEL[st]}</span>
                  <h3>{c.title}</h3>
                  {c.run && (
                    <button onClick={() => run(c.id)} disabled={!ctx || st === "running"}>
                      {r ? "Run again" : "Run"}
                    </button>
                  )}
                </div>
                <p class="what">{c.what}</p>
                {c.second && <p class="second">Needs a second account: {c.second}</p>}
                {r?.evidence && <pre class="evidence">{r.evidence}</pre>}
              </li>
            );
          })}
        </ol>
      </section>

      {ctx && <Relay ctx={ctx} />}
      {ctx && <Together ctx={ctx} record={record} />}
      {ctx && <Inbox ctx={ctx} record={record} />}
      <LinkLab record={record} />
      {ctx && <Files ctx={ctx} record={record} />}
      {ctx && (me?.level === "owner" || me?.level === "admin") && <SizeProbe ctx={ctx} record={record} />}
      {ctx && <Install ctx={ctx} />}
      {ctx && <Cleanup ctx={ctx} />}
    </main>
  );
}

function CopyResults() {
  const [done, setDone] = useState("");
  const copy = () => {
    const md = Object.entries(results.value)
      .map(([id, r]) => `### ${id}: ${r.status}\n\n\`\`\`\n${r.evidence}\n\`\`\``)
      .join("\n\n");
    navigator.clipboard.writeText(md).then(
      () => setDone("Copied"),
      () => setDone("Copy refused here; Claude can read the saved results instead"),
    );
  };
  return (
    <>
      <button onClick={copy}>Copy results as Markdown</button>
      {done && <span class="muted small">{done}</span>}
    </>
  );
}

type Rec = (id: string, r: Omit<Result, "at">) => void;

interface SpikeDoc {
  at?: number;
  level?: string;
  assets?: string[];
  dmTest?: Sealed;
  pingAt?: number;
}

function Together({ ctx, record }: { ctx: Ctx; record: Rec }) {
  const { p, uid } = ctx;
  const db = p.caps.db;
  const room = p.caps.room;
  const [members, setMembers] = useState<DocSnap[]>([]);
  const [spikes, setSpikes] = useState<DocSnap[]>([]);
  const [peers, setPeers] = useState<{ peer: string; uid: string | null; isMe: boolean; presence: Record<string, unknown> }[]>([]);
  const [heard, setHeard] = useState<string[]>([]);
  const [dmOpen, setDmOpen] = useState<Record<string, string>>({});
  const lastPing = useRef<Record<string, number>>({});
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!db) return;
    const un1 = db.collection("members").onSnapshot(
      (s) => {
        setMembers(s.docs);
        for (const d of s.docs) {
          if (d.id === uid) continue;
          const at = (d.data() as SpikeDoc | undefined)?.pingAt;
          if (at && lastPing.current[d.id] !== undefined && lastPing.current[d.id] !== at) {
            const ms = Date.now() - at;
            setHeard((h) => [`database ping from another member after ${ms} ms (includes clock skew)`, ...h].slice(0, 8));
            record("live-db", { status: ms < 35000 ? "pass" : "fail", evidence: `another member's write reached this page after ${ms} ms (sender clock vs mine)` });
          }
          if (at) lastPing.current[d.id] = at;
        }
      },
      (e) => setHeard((h) => [`members listener ended: ${e.code}`, ...h]),
    );
    const un2 = db.collection("spike").onSnapshot((s) => setSpikes(s.docs), () => {});
    return () => {
      un1();
      un2();
    };
  }, [db]);

  useEffect(() => {
    if (!room) return;
    const un1 = p.presence.onPeers((ps) => setPeers(ps as typeof peers));
    p.presence.set({ status: "online", ch: "spike", typingIn: null, ts: Date.now() });
    const un2 = room.on("ping", (m) => {
      if (m.sameTab) return;
      const at = (m.data as { at?: number } | undefined)?.at ?? 0;
      const ms = Date.now() - at;
      setHeard((h) => [`room ping from a peer after ${ms} ms`, ...h].slice(0, 8));
      record("live-room", { status: "pass", evidence: `room ping from another ${m.isMe ? "tab of mine" : "member"} heard after ${ms} ms (clock skew included); guest: ${m.guest}` });
      // Part B step 8: a ping heard while this window is hidden raises a desktop notification.
      const n = p.caps.desktop?.notification;
      // A minimised desktop window does not report document.hidden, so also notify when it lacks focus.
      if (n && (document.hidden || !document.hasFocus())) {
        n.show({ body: "Room ping from another member" }).then(
          () => setHeard((h) => ["notification shown for a ping heard while hidden", ...h].slice(0, 8)),
          (e: unknown) => setHeard((h) => [`notification failed: ${(e as { code?: string })?.code ?? String(e)}`, ...h].slice(0, 8)),
        );
      }
    });
    return () => {
      un1();
      un2();
    };
  }, [room]);

  // Try to open other members' sealed test DMs.
  useEffect(() => {
    if (!db) return;
    const todo = spikes.filter((d) => d.id !== uid && (d.data() as SpikeDoc | undefined)?.dmTest);
    if (todo.length === 0) return;
    void (async () => {
      const { kp } = await ensureKeys(ctx);
      const out: Record<string, string> = {};
      for (const d of todo) {
        const s = (d.data() as SpikeDoc).dmTest!;
        if (!s.keys[uid]) {
          out[d.id] = "not addressed to me (run the encryption check on their side again after mine)";
          continue;
        }
        out[d.id] = await open<{ text: string }>(s, uid, kp.priv).then((x) => `decrypted: “${x.text}”`, () => "FAILED to decrypt");
      }
      setDmOpen(out);
      const vals = Object.values(out);
      if (vals.some((v) => v.startsWith("decrypted"))) {
        record("dm-cross", { status: vals.some((v) => v.startsWith("FAILED")) ? "fail" : "pass", evidence: vals.join("\n") });
      }
    })();
  }, [spikes]);

  const ids = useMemo(() => [...new Set([...members.map((m) => m.id), ...spikes.map((s) => s.id), ...peers.map((x) => x.uid).filter((x): x is string => !!x)])], [members, spikes, peers]);
  const names = useNames(p, ids);

  const pingDb = async () => {
    if (!db) return;
    const doc = db.doc(`members/${uid}`);
    const cur = ((await doc.get()).data() ?? {}) as Record<string, unknown>;
    await doc.set({ ...cur, pingAt: Date.now(), lastSeenAt: Date.now() }).catch((e) => setHeard((h) => [`ping write refused: ${e.code}`, ...h]));
  };
  const onType = () => {
    p.presence.set({ status: "online", ch: "spike", typingIn: "spike", ts: Date.now() });
    if (typingTimer.current) clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(() => p.presence.set({ status: "online", ch: "spike", typingIn: null, ts: Date.now() }), 4000);
  };

  return (
    <section class="panel" aria-label="With others">
      <h2>With others</h2>
      <p class="muted">Open this page from a second account (or a second tab on localhost) to see these fill in.</p>
      <div class="grid2">
        <div>
          <h3>Members who opened the app</h3>
          <ul class="people">
            {members.map((m) => {
              const d = m.data() as { lastSeenAt?: number } | undefined;
              return (
                <li key={m.id}>
                  <span>{nameOf(names, m.id, uid)}</span>
                  <span class="muted small">{d?.lastSeenAt ? new Date(d.lastSeenAt).toLocaleString() : ""}</span>
                </li>
              );
            })}
            {members.length === 0 && <li class="muted">Nobody yet.</li>}
          </ul>
          <button onClick={pingDb} disabled={!db}>
            Ping everyone through the database
          </button>
        </div>
        <div>
          <h3>People here now</h3>
          <ul class="people">
            {peers.map((x) => (
              <li key={x.peer}>
                <span class={`dot ${x.presence.status === "away" ? "away" : "on"}`} aria-hidden="true" />
                <span>{nameOf(names, x.uid, uid)}</span>
                {x.presence.typingIn ? <span class="typing">typing…</span> : null}
              </li>
            ))}
            {peers.length === 0 && <li class="muted">{room ? "Waiting for the room…" : "Presence is not available in this view."}</li>}
          </ul>
          <label class="field">
            <span>Type here to show “typing…” to others</span>
            <input id="typing-probe" type="text" onInput={onType} placeholder="Test text only" />
          </label>
          <button onClick={() => p.presence.ping("*")} disabled={!room}>
            Ping everyone through the room
          </button>
        </div>
      </div>
      {heard.length > 0 && (
        <>
          <h3>Heard</h3>
          <pre class="evidence">{heard.join("\n")}</pre>
        </>
      )}
      <h3>Encrypted test DMs from others</h3>
      <ul class="people">
        {Object.entries(dmOpen).map(([id, v]) => (
          <li key={id}>
            <span>{nameOf(names, id, uid)}</span>
            <span class="small">{v}</span>
          </li>
        ))}
        {Object.keys(dmOpen).length === 0 && <li class="muted">None yet. Both accounts run “DM encryption in the frame”.</li>}
      </ul>
      <h3>Files from others</h3>
      <div class="thumbs">
        {spikes
          .filter((d) => d.id !== uid)
          .flatMap((d) => ((d.data() as SpikeDoc | undefined)?.assets ?? []).map((a) => ({ a, by: d.id })))
          .map(({ a, by }) => (
            <figure key={a}>
              <img src={p.files ? p.files.url(a) : `/_blob/${a}`} alt="" width={48} height={48} onError={(e) => ((e.currentTarget as HTMLImageElement).alt = "not an image")} />
              <figcaption class="small">
                <a href={`/_blob/${a}`} target="_blank" rel="noopener">
                  Open
                </a>{" "}
                · {nameOf(names, by, uid)}
              </figcaption>
            </figure>
          ))}
      </div>
    </section>
  );
}

function Inbox({ ctx, record }: { ctx: Ctx; record: Rec }) {
  const db = ctx.p.caps.db;
  const [docs, setDocs] = useState<DocSnap[]>([]);
  useEffect(() => {
    if (!db) return;
    return db.collection("inbox").onSnapshot((s) => {
      setDocs(s.docs);
      const via = s.docs.filter((d) => (d.data() as { via?: string } | undefined)?.via === "claude");
      if (via.length) record("claude-write", { status: "pass", evidence: `${via.length} inbox doc(s) written by Claude from outside the page are readable here` });
    }, () => {});
  }, [db]);
  return (
    <section class="panel" aria-label="Posts from Claude">
      <h2>Posts written by Claude from elsewhere</h2>
      <p class="muted">Claude in a chat or in Claude Code can write cards to inbox/ in this artifact's database. They appear here live.</p>
      <ul class="cards">
        {docs.map((d) => {
          const v = (d.data() ?? {}) as { title?: unknown; desc?: unknown; url?: unknown; kind?: unknown; via?: unknown };
          const url = typeof v.url === "string" && v.url.startsWith("https://") ? v.url : null;
          return (
            <li key={d.id} class="card">
              <span class="pill manual">{String(v.kind ?? "post")}</span>
              <strong>{String(v.title ?? "Untitled")}</strong>
              <span>{String(v.desc ?? "")}</span>
              {url && (
                <a href={url} target="_blank" rel="noopener">
                  Open in Claude
                </a>
              )}
              <span class="muted small">via {String(v.via ?? "?")}</span>
            </li>
          );
        })}
        {docs.length === 0 && <li class="muted">Nothing yet.</li>}
      </ul>
    </section>
  );
}

function LinkLab({ record }: { record: Rec }) {
  const [text, setText] = useState("");
  const rows = text
    .split(/\s+/)
    .filter(Boolean)
    .map((u) => ({ u, c: classifyLink(u) }));
  const save = () =>
    record("link-patterns", {
      status: rows.length && rows.every((r) => r.c) ? "pass" : "partial",
      evidence: rows.map((r) => `${r.c ? r.c.kind : "not recognised"}: ${shape(r.u)}`).join("\n"),
    });
  return (
    <section class="panel" aria-label="Claude link patterns">
      <h2>Claude link patterns</h2>
      <p class="muted">Paste a real shared chat link, an artifact link and a Claude Doc link from this account, one per line. Only the link shape is saved.</p>
      <label class="field">
        <span>Links</span>
        <textarea id="link-lab" rows={4} value={text} onInput={(e) => setText((e.currentTarget as HTMLTextAreaElement).value)} placeholder="https://claude.ai/share/…" />
      </label>
      {rows.length > 0 && (
        <table class="tbl">
          <thead>
            <tr>
              <th>Link shape</th>
              <th>Detected as</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <td class="mono">{shape(r.u)}</td>
                <td>{r.c ? r.c.label : "Not a Claude link"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <button onClick={save} disabled={rows.length === 0}>
        Record these results
      </button>
    </section>
  );
}

/** A link with its ids masked, e.g. https://claude.ai/share/<id>. */
function shape(u: string): string {
  try {
    const x = new URL(u);
    return `${x.origin}${x.pathname.replace(/[A-Za-z0-9_-]{12,}/g, "<id>")}`;
  } catch {
    return "(not a URL)";
  }
}

function Files({ ctx, record }: { ctx: Ctx; record: Rec }) {
  const f = ctx.p.files;
  const [msg, setMsg] = useState("");
  const up = async (blob: Blob, name: string, type: string) => {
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
      ctx.remember({ assets: [...((extras.value.assets as string[] | undefined) ?? []), r.id] });
      record("assets-large", { status: "pass", evidence: s });
    } catch (e) {
      const s = `${name}: ${(e as { code?: string }).code ?? "error"} ${(e as { message?: string }).message ?? ""}`;
      setMsg(s);
      record("assets-large", { status: "fail", evidence: s });
    }
  };
  return (
    <section class="panel" aria-label="Large files">
      <h2>Large and unusual files</h2>
      {!f && <p class="muted">Uploads are not available to you in this view.</p>}
      <div class="actions">
        <button disabled={!f} onClick={() => up(paddedPdf(19 * 1024 * 1024), "m0-19mib.pdf", "application/pdf")}>
          Upload a generated 19 MiB PDF
        </button>
        <button onClick={() => up(paddedPdf(21 * 1024 * 1024), "m0-21mib.pdf", "application/pdf")}>Try a 21 MiB PDF</button>
        <label class="file">
          <span>Pick a file</span>
          <input
            id="file-pick"
            type="file"
            onChange={(e) => {
              const file = (e.currentTarget as HTMLInputElement).files?.[0];
              if (file) void up(file, file.name, file.type || "application/octet-stream");
            }}
          />
        </label>
      </div>
      {msg && <p class="status-line">{msg}</p>}
    </section>
  );
}

function SizeProbe({ ctx, record }: { ctx: Ctx; record: Rec }) {
  const [typed, setTyped] = useState("");
  const [prog, setProg] = useState("");
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    const r = await probeDbSize(ctx, (n, b) => setProg(`${n} documents, ${(b / 1024 / 1024).toFixed(1)} MiB written`));
    record("db-size", r);
    setProg(r.evidence);
    setBusy(false);
    setTyped("");
  };
  return (
    <section class="panel danger" aria-label="Database size probe">
      <h2>Database size probe (admins)</h2>
      <p>
        Writes 240 KiB test documents until the platform refuses one, up to 400 (about 94 MiB), then deletes them. Real messages are not touched,
        but other people may get quota errors while it runs. Type FILL to start.
      </p>
      <div class="actions">
        <input id="fill-confirm" type="text" value={typed} onInput={(e) => setTyped((e.currentTarget as HTMLInputElement).value)} aria-label="Type FILL to confirm" />
        <button class="warn" disabled={typed !== "FILL" || busy} onClick={go}>
          Run the size probe
        </button>
      </div>
      {prog && <pre class="evidence">{prog}</pre>}
    </section>
  );
}

function Install({ ctx }: { ctx: Ctx }) {
  const d = ctx.p.desktop;
  const [state, setState] = useState("");
  useEffect(() => {
    d?.installState().then(setState, () => {});
  }, [d]);
  if (state !== "available") return null;
  return (
    <section class="panel">
      <h2>Desktop app</h2>
      <p>Install this page as its own app to test notifications and the tray badge.</p>
      <button onClick={() => d!.install().then(setState)}>Install as desktop app</button>
    </section>
  );
}

function Cleanup({ ctx }: { ctx: Ctx }) {
  const [msg, setMsg] = useState("");
  const [armed, setArmed] = useState(false);
  const db = ctx.p.caps.db;
  const go = async () => {
    if (!db) return;
    const bucket = await db.collection(`msg/${ctx.uid}/b`).where("ch", "==", "spike").get().catch(() => null);
    const all = [
      ...(bucket?.docs.map((d) => `msg/${ctx.uid}/b/${d.id}`) ?? []),
      `members/${ctx.uid}/p/profile`,
      `keys/${ctx.uid}/k/spike`,
      `spike/${ctx.uid}`,
    ];
    let n = 0;
    for (const p of all) await db.doc(p).delete().then(() => n++, () => {});
    results.value = {};
    extras.value = {};
    setMsg(`Removed ${n} test documents. Your membership, keys and uploaded files are kept.`);
    setArmed(false);
  };
  return (
    <section class="panel">
      <h2>Clean up</h2>
      <p class="muted">Removes your spike bucket, test profile and saved results. Keeps your membership and DM keys.</p>
      {!armed ? (
        <button onClick={() => setArmed(true)}>Remove my test data…</button>
      ) : (
        <div class="actions">
          <button class="warn" onClick={go}>
            Yes, remove it
          </button>
          <button onClick={() => setArmed(false)}>Keep it</button>
        </div>
      )}
      {msg && <p class="status-line">{msg}</p>}
    </section>
  );
}
