// In-memory stand-in for the `db` capability, for localhost and unit tests.
// Same path grammar, size limits, error codes and access rules as the
// platform (as modelled in manifest.ts). Tabs on one origin share data
// through BroadcastChannel + localStorage, so two tabs act as two members.

import type { CollRef, DB, DbError, DocRef, DocSnap, Query, QuerySnap, Unsub } from "../runtime";
import { allowed, type Level, type Rule } from "../manifest";

const SEG = /^[A-Za-z0-9_\-.~:@+]+$/;
export const MAX_DOC_BYTES = 256 * 1024;
export const MAX_DEPTH = 32;
export const MAX_DOCS = 25_000;
export const MAX_SUBS = 64;

function err(code: string, message: string): DbError {
  return { code, message };
}

function checkPath(path: string, wantEven: boolean): string[] {
  const segs = path.split("/");
  if (segs.length > 16 || path.length > 1000) throw new TypeError(`path too long: ${path}`);
  for (const s of segs) {
    if (!SEG.test(s) || s === "." || s === ".." || s.length > 200) throw new TypeError(`bad path segment "${s}" in ${path}`);
  }
  if ((segs.length % 2 === 0) !== wantEven) {
    throw new TypeError(`${path} has ${segs.length} segments; a ${wantEven ? "document" : "collection"} path needs an ${wantEven ? "even" : "odd"} count`);
  }
  return segs;
}

function depth(v: unknown): number {
  if (v === null || typeof v !== "object") return 0;
  let d = 0;
  for (const x of Object.values(v as object)) d = Math.max(d, depth(x));
  return d + 1;
}

export function bodyBytes(v: unknown): number {
  return new TextEncoder().encode(JSON.stringify(v)).length;
}

function validateBody(data: unknown): DbError | null {
  if (data === null || typeof data !== "object" || Array.isArray(data)) return err("invalid_argument", "document body must be a JSON object");
  if (bodyBytes(data) > MAX_DOC_BYTES) return err("invalid_argument", "document over 256 KiB");
  if (depth(data) > MAX_DEPTH) return err("invalid_argument", "document over 32 levels deep");
  return null;
}

function deepMerge(base: Record<string, unknown>, patch: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    const cur = out[k];
    if (v && typeof v === "object" && !Array.isArray(v) && cur && typeof cur === "object" && !Array.isArray(cur)) {
      out[k] = deepMerge(cur as Record<string, unknown>, v as Record<string, unknown>);
    } else out[k] = v;
  }
  return out;
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

type Msg = { path: string; body: Record<string, unknown> | null };

/** One origin-wide store, replicated across tabs. */
export class SharedStore {
  docs = new Map<string, Record<string, unknown>>();
  private listeners = new Set<() => void>();
  private chan: BroadcastChannel | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  /** Optional total-size cap in bytes, to rehearse quota_exceeded locally. */
  maxTotalBytes: number | null = null;

  constructor(private key: string | null = null, broadcast = false) {
    if (key) {
      try {
        const raw = localStorage.getItem(key);
        if (raw) for (const [p, b] of Object.entries(JSON.parse(raw) as Record<string, Record<string, unknown>>)) this.docs.set(p, b);
      } catch {
        /* storage unavailable: start empty */
      }
    }
    if (broadcast && typeof BroadcastChannel !== "undefined") {
      this.chan = new BroadcastChannel(`${key ?? "cm"}-db`);
      this.chan.onmessage = (e: MessageEvent<Msg>) => this.apply(e.data, false);
    }
  }

  totalBytes(): number {
    let n = 0;
    for (const b of this.docs.values()) n += bodyBytes(b);
    return n;
  }

  apply(m: Msg, local: boolean) {
    if (m.body === null) this.docs.delete(m.path);
    else this.docs.set(m.path, m.body);
    if (local) {
      this.chan?.postMessage(m);
      this.scheduleSave();
    }
    for (const l of this.listeners) l();
  }

  subscribe(fn: () => void): Unsub {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private scheduleSave() {
    if (!this.key || this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      try {
        localStorage.setItem(this.key!, JSON.stringify(Object.fromEntries(this.docs)));
      } catch {
        /* quota or blocked: keep in memory */
      }
    }, 200);
  }
}

export interface ShimViewer {
  uid: string | null;
  level: Level | null;
}

const META = { fromCache: false, hasPendingWrites: false };

function snap(path: string, body: Record<string, unknown> | undefined): DocSnap {
  const id = path.split("/").pop()!;
  const frozen = body ? Object.freeze(clone(body)) : undefined;
  return { id, exists: !!body, data: () => frozen, metadata: META };
}

const tick = () => new Promise<void>((r) => setTimeout(r, 0));

export class ShimDb implements DB {
  private subs = 0;
  constructor(
    readonly store: SharedStore,
    readonly viewer: ShimViewer,
    readonly rules: Rule[],
  ) {}

  canRead(path: string) {
    return allowed(this.rules, path, "read", this.viewer.uid, this.viewer.level);
  }
  canWrite(path: string) {
    return allowed(this.rules, path, "write", this.viewer.uid, this.viewer.level);
  }

  read(path: string): Record<string, unknown> | undefined {
    return this.canRead(path) ? this.store.docs.get(path) : undefined;
  }

  async write(path: string, body: Record<string, unknown> | null): Promise<void> {
    await tick();
    if (!this.canWrite(path)) throw err("invalid_argument", `write refused at ${path}`);
    if (body !== null) {
      const bad = validateBody(body);
      if (bad) throw bad;
      const isNew = !this.store.docs.has(path);
      if (isNew && this.store.docs.size >= MAX_DOCS) throw err("quota_exceeded", "documents in this artifact's database");
      if (this.store.maxTotalBytes !== null) {
        const old = this.store.docs.get(path);
        const next = this.store.totalBytes() - (old ? bodyBytes(old) : 0) + bodyBytes(body);
        if (next > this.store.maxTotalBytes && (isNew || bodyBytes(body) > bodyBytes(old))) throw err("quota_exceeded", "total size of this artifact's database");
      }
    }
    this.store.apply({ path, body: body === null ? null : clone(body) }, true);
  }

  listen(fn: () => void, error?: (e: DbError) => void): Unsub {
    if (this.subs >= MAX_SUBS) {
      queueMicrotask(() => error?.(err("resource_exhausted", "64 subscriptions per view")));
      return () => {};
    }
    this.subs++;
    const un = this.store.subscribe(fn);
    let done = false;
    queueMicrotask(fn);
    return () => {
      if (done) return;
      done = true;
      this.subs--;
      un();
    };
  }

  doc(path: string): DocRef {
    checkPath(path, true);
    return new ShimDocRef(this, path);
  }

  collection(path: string): CollRef {
    checkPath(path, false);
    return new ShimQuery(this, path, [], null, null);
  }
}

class ShimDocRef implements DocRef {
  id: string;
  constructor(
    private db: ShimDb,
    readonly path: string,
  ) {
    this.id = path.split("/").pop()!;
  }
  async get() {
    await tick();
    return snap(this.path, this.db.read(this.path));
  }
  set(data: Record<string, unknown>) {
    return this.db.write(this.path, data);
  }
  async update(data: Record<string, unknown>) {
    const cur = this.db.read(this.path);
    if (!cur) {
      await tick();
      throw err("invalid_argument", "update needs an existing document");
    }
    return this.db.write(this.path, deepMerge(cur, data));
  }
  delete() {
    return this.db.write(this.path, null);
  }
  onSnapshot(next: (s: DocSnap) => void, error?: (e: DbError) => void): Unsub {
    let last: string | undefined;
    return this.db.listen(() => {
      const body = this.db.read(this.path);
      const key = JSON.stringify(body ?? null);
      if (key === last) return;
      last = key;
      next(snap(this.path, body));
    }, error);
  }
  collection(path: string): CollRef {
    return this.db.collection(`${this.path}/${path}`);
  }
}

type Filter = { field: string; op: string; value: unknown };

function cmp(a: unknown, b: unknown): number {
  if (a === b) return 0;
  if (a === undefined) return 1;
  if (b === undefined) return -1;
  return (a as number) < (b as number) ? -1 : 1;
}

function test(v: unknown, f: Filter): boolean {
  switch (f.op) {
    case "==": return v === f.value;
    case "!=": return v !== f.value;
    case "<": return v !== undefined && cmp(v, f.value) < 0;
    case "<=": return v !== undefined && cmp(v, f.value) <= 0;
    case ">": return v !== undefined && cmp(v, f.value) > 0;
    case ">=": return v !== undefined && cmp(v, f.value) >= 0;
    case "in": return (f.value as unknown[]).includes(v);
    case "not-in": return !(f.value as unknown[]).includes(v);
    case "array-contains": return Array.isArray(v) && v.includes(f.value);
    default: return false;
  }
}

class ShimQuery implements CollRef {
  constructor(
    protected db: ShimDb,
    readonly path: string,
    private filters: Filter[],
    private order: { field: string; dir: "asc" | "desc" } | null,
    private lim: number | null,
  ) {}
  where(field: string, op: string, value: unknown): Query {
    if (this.filters.length >= 10) throw err("invalid_argument", "at most 10 filters");
    return new ShimQuery(this.db, this.path, [...this.filters, { field, op, value }], this.order, this.lim);
  }
  orderBy(field: string, dir: "asc" | "desc" = "asc"): Query {
    return new ShimQuery(this.db, this.path, this.filters, { field, dir }, this.lim);
  }
  limit(n: number): Query {
    return new ShimQuery(this.db, this.path, this.filters, this.order, n);
  }
  doc(id?: string): DocRef {
    return this.db.doc(`${this.path}/${id ?? crypto.randomUUID().replace(/-/g, "")}`);
  }
  private compute(): QuerySnap {
    const depthN = this.path.split("/").length + 1;
    let rows: [string, Record<string, unknown>][] = [];
    for (const [p, b] of this.db.store.docs) {
      if (!p.startsWith(this.path + "/") || p.split("/").length !== depthN) continue;
      if (!this.db.canRead(p)) continue;
      if (this.filters.every((f) => test(b[f.field], f))) rows.push([p, b]);
    }
    if (this.order) {
      const { field, dir } = this.order;
      rows.sort((x, y) => cmp(x[1][field], y[1][field]) * (dir === "asc" ? 1 : -1));
    } else rows.sort((x, y) => (x[0] < y[0] ? -1 : 1));
    if (this.lim !== null) rows = rows.slice(0, this.lim);
    const docs = rows.map(([p, b]) => snap(p, b));
    return { docs, size: docs.length, empty: docs.length === 0, metadata: META };
  }
  async get() {
    await tick();
    return this.compute();
  }
  onSnapshot(next: (s: QuerySnap) => void, error?: (e: DbError) => void): Unsub {
    let last: string | undefined;
    return this.db.listen(() => {
      const s = this.compute();
      const key = JSON.stringify(s.docs.map((d) => [d.id, d.data()]));
      if (key === last) return;
      last = key;
      next(s);
    }, error);
  }
}
