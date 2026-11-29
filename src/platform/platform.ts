// The one adapter between the app and the artifact runtime (SPEC section 10).
// The UI never calls claude.use directly; the local shim stands in on localhost.

import type { Caps, DbError, Unsub } from "./runtime";
import type { Bucket } from "../domain/buckets";
import { bucketPath } from "../domain/buckets";

export interface Presence {
  status: "online" | "away";
  ch?: string | null;
  typingIn?: string | null;
  ts: number;
}

export interface PeerView {
  peer: string;
  uid: string | null;
  isMe: boolean;
  presence: Partial<Presence>;
}

export interface State {
  lastRead: Record<string, number>;
  drafts: Record<string, string>;
}

export interface Channel {
  id: string;
  name: string;
  topic?: string;
  desc?: string;
  createdBy: string;
  createdAt: number;
  archived?: boolean;
  kind: "public" | "private";
}

export interface Member {
  uid: string;
  joinedAt: number;
  lastSeenAt: number;
}

type Cb<T> = (v: T, err?: DbError) => void;

export interface Platform {
  caps: Caps;
  identity: {
    me(): Promise<string | null>;
    profiles(ids: string[]): Promise<Record<string, { name: string; avatar?: string; color?: string }>>;
    search(q: string): Promise<{ id: string; name: string }[]>;
    canWrite(): Promise<boolean | null>;
    isAdmin(): Promise<boolean>;
  };
  store: {
    watchMemberBuckets(uid: string, sinceWeek: string, cb: Cb<Bucket[]>): Unsub;
    loadMemberBuckets(uid: string, fromWeek: string, toWeek: string): Promise<Bucket[]>;
    writeBucket(uid: string, id: string, b: Bucket): Promise<void>;
    watchChannels(cb: Cb<Channel[]>): Unsub;
    watchMembers(cb: Cb<Member[]>): Unsub;
    getState(uid: string): Promise<State>;
    setState(uid: string, s: State): Promise<void>;
  };
  presence: {
    set(p: Presence): void;
    onPeers(cb: (peers: PeerView[]) => void): Unsub;
    ping(target: string): void;
  };
  files: {
    upload(f: File | Blob, type?: string): Promise<{ id: string; url: string; size: number; type: string }>;
    url(id: string): string;
  } | null;
  ai: {
    summarize(text: string): Promise<string>;
  } | null;
  desktop: {
    notify(body: string): Promise<void>;
    setBadge(n: number): Promise<void>;
    installState(): Promise<string>;
    install(): Promise<string>;
  } | null;
}

/** Serialises writes per document: one write at a time, latest body wins. */
export class WriteQueue {
  private chains = new Map<string, Promise<void>>();
  run(key: string, fn: () => Promise<void>): Promise<void> {
    const prev = this.chains.get(key) ?? Promise.resolve();
    const next = prev.catch(() => {}).then(fn);
    this.chains.set(key, next);
    void next.finally(() => {
      if (this.chains.get(key) === next) this.chains.delete(key);
    });
    return next;
  }
}

function bucketsOf(docs: { data(): Record<string, unknown> | undefined }[]): Bucket[] {
  return docs.map((d) => d.data() as unknown as Bucket).filter(Boolean);
}

export function createPlatform(caps: Caps): Platform {
  const { db, user, room, assets, sample, desktop } = caps;
  const queue = new WriteQueue();
  const noDb = (cb: Cb<never[]>) => {
    queueMicrotask(() => cb([], { code: "not_granted", message: "db is not available in this view" }));
    return () => {};
  };

  return {
    caps,
    identity: {
      me: async () => (user ? user.id() : null),
      profiles: async (ids) => {
        if (!user) return Object.fromEntries(ids.map((id) => [id, { name: "" }]));
        const ps = await user.profiles(ids);
        return Object.fromEntries(Object.entries(ps).map(([id, p]) => [id, { name: p.name, avatar: p.avatarUrl, color: p.color }]));
      },
      search: async (q) => (user ? (await user.search(q)).map((p) => ({ id: p.id, name: p.name })) : []),
      canWrite: async () => (user ? user.can("data.write") : null),
      isAdmin: async () => (user ? user.canEdit() : false),
    },
    store: {
      watchMemberBuckets(uid, sinceWeek, cb) {
        if (!db) return noDb(cb);
        return db
          .collection(`msg/${uid}/b`)
          .where("wk", ">=", sinceWeek)
          .onSnapshot((s) => cb(bucketsOf(s.docs)), (e) => cb([], e));
      },
      async loadMemberBuckets(uid, fromWeek, toWeek) {
        if (!db) return [];
        const s = await db.collection(`msg/${uid}/b`).where("wk", ">=", fromWeek).where("wk", "<=", toWeek).get();
        return bucketsOf(s.docs);
      },
      writeBucket(uid, id, b) {
        if (!db) return Promise.reject({ code: "not_granted", message: "db is not available" });
        const path = bucketPath(uid, id);
        return queue.run(path, () => db.doc(path).set(b as unknown as Record<string, unknown>));
      },
      watchChannels(cb) {
        if (!db) return noDb(cb);
        return db.collection("channels").onSnapshot(
          (s) => cb(s.docs.map((d) => ({ ...(d.data() as unknown as Channel), id: d.id }))),
          (e) => cb([], e),
        );
      },
      watchMembers(cb) {
        if (!db) return noDb(cb);
        return db.collection("members").onSnapshot(
          (s) => cb(s.docs.map((d) => ({ ...(d.data() as unknown as Member), uid: d.id }))),
          (e) => cb([], e),
        );
      },
      async getState(uid) {
        const empty: State = { lastRead: {}, drafts: {} };
        if (!db) return empty;
        const s = await db.doc(`data/users/${uid}/state`).get();
        return s.exists ? ({ ...empty, ...(s.data() as unknown as State) }) : empty;
      },
      setState(uid, s) {
        if (!db) return Promise.resolve();
        const path = `data/users/${uid}/state`;
        return queue.run(path, () => db.doc(path).set(s as unknown as Record<string, unknown>));
      },
    },
    presence: {
      set(p) {
        room?.presence({ ...p }).catch(() => {});
      },
      onPeers(cb) {
        if (!room) return () => {};
        return room.onPeers((c) =>
          cb(c.peers.map((p) => ({ peer: p.peer, uid: p.by, isMe: p.isMe, presence: p.presence as Partial<Presence> }))),
        );
      },
      ping(target) {
        room?.emit("ping", { target, at: Date.now() }).catch(() => {});
      },
    },
    files: assets
      ? {
          async upload(f, type) {
            const r = await assets.upload(f, type ? { type } : undefined);
            return { id: r.id, url: r.url, size: r.sizeBytes, type: r.contentType };
          },
          url: (id) => {
            const shim = (globalThis as { __cmShimBlobs?: Map<string, { url: string }> }).__cmShimBlobs;
            return shim?.get(id)?.url ?? `/_blob/${id}`;
          },
        }
      : null,
    ai: sample
      ? {
          async summarize(text) {
            const r = await sample(
              "Summarize the text below in at most two plain sentences for a team chat link card. Reply with the summary only.\n\n<text>\n" + text + "\n</text>",
              { modelTier: "quick" },
            );
            return r.text.trim();
          },
        }
      : null,
    desktop: desktop
      ? {
          async notify(body) {
            await desktop.notification?.show({ body: body.slice(0, 300) });
          },
          async setBadge(n) {
            await desktop.app?.dock.setBadge(n > 0 ? String(n) : "");
          },
          installState: () => desktop.install.state(),
          install: () => desktop.install.request(),
        }
      : null,
  };
}
