// M0 follow-up: can people outside the owner's organization post, when the
// platform lets them read the database and use the room but never write?
// Route tested here: a guest sends a post through the room; any open page
// that can write (the owner's or an Editor's) stores it in relay/<id>, keyed
// on the platform's own sender id (m.by), and acks it. The guest keeps unacked
// posts in an outbox in this browser and resends them when a relay is online.

import { useEffect, useRef, useState } from "preact/hooks";
import type { Ctx } from "./checks";
import type { DocSnap, RoomMessage } from "../platform/runtime";

const OUTBOX_KEY = "cm-relay-outbox";
const MAX_TEXT = 4000;
const PROBE_SIZES = [1_000, 16_000, 64_000, 256_000, 1_000_000];

interface Post {
  id: string;
  text: string;
  sentAt: number;
}

function loadOutbox(): Post[] {
  try {
    const raw = localStorage.getItem(OUTBOX_KEY);
    const v = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(v) ? (v as Post[]).filter((p) => typeof p?.id === "string" && typeof p?.text === "string") : [];
  } catch {
    return [];
  }
}

function saveOutbox(posts: Post[]) {
  try {
    localStorage.setItem(OUTBOX_KEY, JSON.stringify(posts));
  } catch {
    /* storage blocked: the outbox lives only in memory */
  }
}

const newId = () => `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
const errCode = (e: unknown) => (e as { code?: string })?.code ?? (e as Error)?.message ?? String(e);

export function Relay({ ctx }: { ctx: Ctx }) {
  const { p, uid, level } = ctx;
  const room = p.caps.room;
  const db = p.caps.db;
  const canStore = level === "owner" || level === "admin";

  const [text, setText] = useState("");
  const [outbox, setOutbox] = useState<Post[]>(loadOutbox);
  const [stored, setStored] = useState<DocSnap[]>([]);
  const [log, setLog] = useState<string[]>([]);
  const [relayOnline, setRelayOnline] = useState(false);
  const [names, setNames] = useState<Record<string, string>>({});
  const outboxRef = useRef(outbox);
  outboxRef.current = outbox;

  const note = (s: string) => setLog((l) => [`${new Date().toLocaleTimeString()} ${s}`, ...l].slice(0, 12));
  const setBox = (next: Post[]) => {
    setOutbox(next);
    saveOutbox(next);
  };

  // Stored posts, readable by everyone at interact (guests included).
  useEffect(() => {
    if (!db) return;
    return db
      .collection("relay")
      .orderBy("storedAt", "desc")
      .limit(30)
      .onSnapshot(
        (s) => setStored(s.docs),
        (e) => note(`reading relay/ failed: ${e.code}`),
      );
  }, [db]);

  // Names for the senders shown.
  const senderKey = stored.map((d) => (d.data()?.by as string) ?? "").join(",");
  useEffect(() => {
    const ids = [...new Set(stored.map((d) => d.data()?.by as string).filter(Boolean))];
    if (ids.length === 0) return;
    p.identity.profiles(ids).then((ps) => setNames(Object.fromEntries(Object.entries(ps).map(([id, v]) => [id, v.name]))), () => {});
  }, [senderKey]);

  // Who can store right now: peers whose presence says relay.
  useEffect(() => {
    if (!room) return;
    if (canStore) void room.presence({ relay: true }).catch(() => {});
    const check = () => setRelayOnline(room.peers().some((x) => !x.sameTab && x.presence?.relay === true));
    check();
    return room.onPeers(check);
  }, [room, canStore]);

  // Relay side: store what guests send, then ack.
  useEffect(() => {
    if (!room || !db || !canStore) return;
    const onPost = (m: RoomMessage) => {
      if (m.sameTab || !m.by) return;
      const d = m.data as Partial<Post> | undefined;
      if (!d || typeof d.id !== "string" || !/^[A-Za-z0-9]{6,40}$/.test(d.id) || typeof d.text !== "string") return;
      if (d.text.length === 0 || d.text.length > MAX_TEXT) return;
      const ref = db.doc(`relay/${d.id}`);
      ref
        .get()
        .then((s) => {
          if (s.exists) return; // already stored: just ack again
          return ref.set({ by: m.by, guest: m.guest, text: d.text, sentAt: typeof d.sentAt === "number" ? d.sentAt : null, storedAt: Date.now(), storedBy: uid });
        })
        .then(
          () => room.emit("ack", { id: d.id, to: m.by }),
          (e) => note(`could not store a post: ${errCode(e)}`),
        )
        .catch(() => {});
    };
    const onProbe = (m: RoomMessage) => {
      if (m.sameTab || !m.by) return;
      const d = m.data as { size?: number; pad?: string } | undefined;
      const got = typeof d?.pad === "string" ? d.pad.length : -1;
      note(`size probe heard: ${got} characters (sender said ${d?.size})`);
      void db
        .doc(`relayprobe/${m.by}`)
        .get()
        .then((s) => {
          const prev = (s.data()?.heard as number[] | undefined) ?? [];
          return db.doc(`relayprobe/${m.by}`).set({ heard: [...prev, got].slice(-20), guest: m.guest, at: Date.now() });
        })
        .catch(() => {});
    };
    const u1 = room.on("post", onPost);
    const u2 = room.on("probe", onProbe);
    return () => {
      u1();
      u2();
    };
  }, [room, db, canStore]);

  // Sender side: acks clear the outbox.
  useEffect(() => {
    if (!room) return;
    return room.on("ack", (m) => {
      const d = m.data as { id?: string; to?: string } | undefined;
      if (!d?.id || d.to !== uid) return;
      if (!outboxRef.current.some((x) => x.id === d.id)) return;
      setBox(outboxRef.current.filter((x) => x.id !== d.id));
      note(`stored and acknowledged: ${d.id}`);
    });
  }, [room]);

  // Resend unacked posts every 5 s while a relay is online.
  useEffect(() => {
    if (!room || !relayOnline) return;
    const flush = () => {
      for (const post of outboxRef.current) void room.emit("post", post).catch((e) => note(`send failed: ${errCode(e)}`));
    };
    flush();
    const t = setInterval(() => outboxRef.current.length > 0 && flush(), 5000);
    return () => clearInterval(t);
  }, [room, relayOnline]);

  const send = () => {
    const t = text.trim();
    if (!t || t.length > MAX_TEXT) return;
    const post: Post = { id: newId(), text: t, sentAt: Date.now() };
    setBox([...outboxRef.current, post]);
    setText("");
    if (room && relayOnline) void room.emit("post", post).catch((e) => note(`send failed: ${errCode(e)}`));
    else note("no relay online: kept in this browser's outbox");
  };

  const probe = async () => {
    if (!room) return;
    for (const size of PROBE_SIZES) {
      await room.emit("probe", { size, pad: "x".repeat(size) }).then(
        () => note(`size probe ${size}: sent`),
        (e) => note(`size probe ${size}: refused (${errCode(e)})`),
      );
    }
  };

  // Calls: does this view allow a microphone, a camera and a peer connection?
  const [callProbe, setCallProbe] = useState("");
  const probeCalls = async () => {
    const lines: string[] = [`in the installed app's window: ${p.caps.desktop?.notification ? "yes" : "no"}`];
    const media = navigator.mediaDevices;
    lines.push(`navigator.mediaDevices: ${media ? "present" : "absent"}`);
    for (const [label, c] of [["microphone", { audio: true }], ["camera", { video: true }]] as const) {
      if (!media?.getUserMedia) {
        lines.push(`${label}: getUserMedia absent`);
        continue;
      }
      try {
        const s = await media.getUserMedia(c);
        lines.push(`${label}: allowed (${s.getTracks().length} track)`);
        s.getTracks().forEach((t) => t.stop());
      } catch (e) {
        lines.push(`${label}: ${(e as Error)?.name ?? "error"}: ${(e as Error)?.message ?? String(e)}`);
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
      lines.push(`RTCPeerConnection: ${(e as Error)?.name ?? "error"}: ${(e as Error)?.message ?? String(e)}`);
    }
    const out = lines.join("\n");
    setCallProbe(out);
    // A guest cannot save, so ask a relay to store this report as a post.
    const post: Post = { id: newId(), text: `[call probe]\n${out}`, sentAt: Date.now() };
    if (canStore && db) void db.doc(`relay/${post.id}`).set({ by: uid, guest: false, text: post.text, sentAt: post.sentAt, storedAt: Date.now(), storedBy: uid }).catch(() => {});
    else setBox([...outboxRef.current, post]);
  };

  const fmt = (ms: unknown) => (typeof ms === "number" ? new Date(ms).toLocaleTimeString() : "?");

  return (
    <section class="panel" aria-label="Posting through a relay">
      <h2>Posting through a relay</h2>
      <p class="muted">
        For people who can read but not save. Your post goes through the room to an open page that can save (the owner's), which stores it and
        confirms. Unconfirmed posts wait in this browser and are resent when a relay is online.
      </p>
      <p class="status-line">
        {canStore ? "This page is a relay: it stores posts it hears." : relayOnline ? "A relay is online." : "No relay online right now."}
        {" "}
        Waiting to be stored from this browser: <strong>{outbox.length}</strong>
      </p>
      <label class="field">
        <span>Test post (made-up text only)</span>
        <textarea rows={2} maxLength={MAX_TEXT} value={text} onInput={(e) => setText((e.target as HTMLTextAreaElement).value)} />
      </label>
      <div class="actions">
        <button class="primary" onClick={send} disabled={!room || !text.trim()}>
          Send through relay
        </button>
        <button onClick={probe} disabled={!room}>
          Send size probe
        </button>
        <button onClick={probeCalls}>Check calls (microphone, camera, peer connection)</button>
      </div>
      {callProbe && <pre class="evidence">{callProbe}</pre>}
      {log.length > 0 && <pre class="evidence">{log.join("\n")}</pre>}
      <h3>Stored posts</h3>
      {stored.length === 0 ? (
        <p class="muted small">None yet.</p>
      ) : (
        <ul class="cards">
          {stored.map((d) => {
            const v = d.data() ?? {};
            const by = v.by as string;
            return (
              <li key={d.id} class="card">
                <span class="small muted">
                  {by === uid ? "You" : names[by] || "Someone"}
                  {v.guest ? " (guest)" : ""} · sent {fmt(v.sentAt)} · stored {fmt(v.storedAt)}
                </span>
                <span>{String(v.text ?? "")}</span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
