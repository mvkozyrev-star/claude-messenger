// Admin tools: storage meter, export, retention, audit log. Pure helpers
// first (tested), then the parts that read and write the database.

import type { AssetsCap, DB } from "../platform/runtime";
import type { Bucket, Conv, Msg } from "./model";

export const DOC_LIMIT = 25_000;
export const AUDIT_CAP = 400;

export interface AuditEntry {
  t: number;
  by: string;
  /** "delete" a message, "role" change, "retention" run, "group" deleted, "name" set for someone else. */
  what: "delete" | "role" | "retention" | "group" | "name" | "rename" | "remove";
  conv?: string;
  msg?: string;
  /** Whose message, or whose level. */
  of?: string;
  detail?: string;
}

/** `audit/<yyyy-mm>`, in UTC. */
export function auditMonth(t: number): string {
  const d = new Date(t);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function newestIn(b: Bucket): number {
  let n = 0;
  for (const m of Object.values(b.msgs ?? {})) n = Math.max(n, m.st ?? 0, m.ed ?? 0);
  return n;
}

/** Buckets whose every message is older than `days` days: those retention removes. */
export function staleBuckets(docs: { id: string; b: Bucket }[], days: number, now: number): string[] {
  const cutoff = now - days * 86_400_000;
  return docs.filter((d) => newestIn(d.b) < cutoff).map((d) => d.id);
}

/** File ids that messages in these buckets point to. */
export function filesIn(buckets: Bucket[]): Set<string> {
  const out = new Set<string>();
  for (const b of buckets) for (const m of Object.values(b.msgs ?? {})) if (m.file?.id) out.add(m.file.id);
  return out;
}

export interface ExportMsg {
  id: string;
  conv: string;
  by: string;
  name: string;
  at: string;
  text: string;
  thread?: string;
  link?: { url: string; title: string };
  file?: { name: string; size: number };
  edited?: boolean;
  deleted?: boolean;
  encrypted?: boolean;
  viaClaude?: boolean;
}

export interface ExportFile {
  app: "RoomTalk";
  exportedAt: string;
  from: string;
  to: string;
  chats: { id: string; name: string; kind: string; members: string[] }[];
  messages: ExportMsg[];
}

/**
 * Turn stored buckets into an export. `open` returns a message's text and
 * card when it is encrypted and this device can read it, else null.
 */
export function buildExport(
  chats: Conv[],
  buckets: Bucket[],
  from: number,
  to: number,
  nameOf: (uid: string) => string,
  titleOf: (c: Conv) => string,
  open: (id: string, m: Msg) => { text: string; card?: { url: string; title: string } } | null,
  now: number,
): ExportFile {
  const ids = new Set(chats.map((c) => c.id));
  const messages: ExportMsg[] = [];
  for (const b of buckets) {
    if (!ids.has(b.conv)) continue;
    for (const [id, m] of Object.entries(b.msgs ?? {})) {
      if (m.st < from || m.st >= to) continue;
      const base: ExportMsg = { id, conv: b.conv, by: m.by, name: nameOf(m.by), at: new Date(m.st).toISOString(), text: "" };
      if (m.thr) base.thread = m.thr;
      if (m.via === "claude") base.viaClaude = true;
      if (m.del) {
        messages.push({ ...base, deleted: true });
        continue;
      }
      if (m.ed) base.edited = true;
      if (m.enc || m.genc) {
        const p = open(id, m);
        if (!p) {
          messages.push({ ...base, encrypted: true, text: "[encrypted; this device has no key for it]" });
          continue;
        }
        base.text = p.text;
        if (p.card) base.link = { url: p.card.url, title: p.card.title };
      } else {
        base.text = m.text;
        if (m.card) base.link = { url: m.card.url, title: m.card.title };
      }
      if (m.file) base.file = { name: m.file.name, size: m.file.size };
      messages.push(base);
    }
  }
  messages.sort((a, b) => (a.conv === b.conv ? a.at.localeCompare(b.at) : a.conv.localeCompare(b.conv)));
  return {
    app: "RoomTalk",
    exportedAt: new Date(now).toISOString(),
    from: new Date(from).toISOString(),
    to: new Date(to).toISOString(),
    chats: chats.map((c) => ({ id: c.id, name: titleOf(c), kind: c.kind, members: c.members.map(nameOf) })),
    messages,
  };
}

export function exportMarkdown(x: ExportFile): string {
  const lines: string[] = [`# RoomTalk export`, ``, `${x.from.slice(0, 10)} to ${x.to.slice(0, 10)}, exported ${x.exportedAt.slice(0, 16).replace("T", " ")} UTC`, ``];
  for (const c of x.chats) {
    lines.push(`## ${c.kind === "group" ? "# " : ""}${c.name}`, ``, `Members: ${c.members.join(", ")}`, ``);
    const ms = x.messages.filter((m) => m.conv === c.id);
    if (ms.length === 0) lines.push(`_No messages in this range._`, ``);
    for (const m of ms) {
      const head = `**${m.name}** · ${m.at.slice(0, 16).replace("T", " ")}${m.thread ? " · in a thread" : ""}${m.edited ? " · edited" : ""}${m.viaClaude ? " · via Claude" : ""}`;
      lines.push(head);
      if (m.deleted) lines.push(`_deleted_`);
      else {
        if (m.text) lines.push(m.text.replace(/\n/g, "  \n"));
        if (m.link) lines.push(`[${m.link.title || m.link.url}](${m.link.url})`);
        if (m.file) lines.push(`📎 ${m.file.name} (${m.file.size} bytes)`);
      }
      lines.push(``);
    }
  }
  return lines.join("\n");
}

/** UTC midnight of a yyyy-mm-dd date input; NaN when empty or invalid. */
export function dayStart(v: string): number {
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? Date.parse(`${v}T00:00:00Z`) : NaN;
}

// ---- database ----------------------------------------------------------------

export interface Storage {
  docs: number;
  bytes: number;
  byCollection: Record<string, number>;
  oldestWeek: string | null;
}

const COLLECTIONS = ["conv", "b", "people", "pk", "gk", "f", "fc", "inbox", "audit", "members", "dms", "keys", "msg"];

/** Count documents and approximate their size (JSON length). */
export async function measure(db: DB): Promise<Storage> {
  const out: Storage = { docs: 0, bytes: 0, byCollection: {}, oldestWeek: null };
  for (const c of COLLECTIONS) {
    const s = await db.collection(c).get().catch(() => null);
    if (!s) continue;
    out.byCollection[c] = s.docs.length;
    out.docs += s.docs.length;
    for (const d of s.docs) {
      const data = d.data() ?? {};
      out.bytes += d.id.length + JSON.stringify(data).length;
      if (c === "b") {
        const wk = (data as { wk?: string }).wk;
        if (wk && (!out.oldestWeek || wk < out.oldestWeek)) out.oldestWeek = wk;
      }
    }
  }
  return out;
}

export async function allBuckets(db: DB): Promise<{ id: string; b: Bucket }[]> {
  const s = await db.collection("b").get();
  return s.docs.map((d) => ({ id: d.id, b: d.data() as unknown as Bucket })).filter((d) => d.b && typeof d.b.conv === "string");
}

export async function appendAudit(db: DB, e: AuditEntry): Promise<void> {
  const ref = db.doc(`audit/${auditMonth(e.t)}`);
  const cur = ((await ref.get()).data()?.entries ?? []) as AuditEntry[];
  await ref.set({ entries: [...cur, e].slice(-AUDIT_CAP) });
}

export async function readAudit(db: DB, months: string[]): Promise<AuditEntry[]> {
  const out: AuditEntry[] = [];
  for (const m of months) {
    const d = await db.doc(`audit/${m}`).get().catch(() => null);
    const es = (d?.data()?.entries ?? []) as AuditEntry[];
    if (Array.isArray(es)) out.push(...es.filter((e) => e && typeof e.t === "number" && typeof e.by === "string"));
  }
  return out.sort((a, b) => b.t - a.t);
}

/**
 * Delete buckets older than `days` days, and the files only they point to.
 * Returns how many buckets and files went.
 */
export async function runRetention(db: DB, days: number, now: number, assets?: AssetsCap | null): Promise<{ buckets: number; files: number }> {
  const all = await allBuckets(db);
  const gone = new Set(staleBuckets(all, days, now));
  const keepFiles = filesIn(all.filter((d) => !gone.has(d.id)).map((d) => d.b));
  const dropFiles = [...filesIn(all.filter((d) => gone.has(d.id)).map((d) => d.b))].filter((f) => !keepFiles.has(f));
  for (const id of gone) await db.doc(`b/${id}`).delete();
  let files = 0;
  for (const f of dropFiles) {
    const ref = db.doc(`f/${f}`);
    const rec = (await ref.get().catch(() => null))?.data() as { parts?: unknown; asset?: unknown } | undefined;
    const parts = Number(rec?.parts ?? 0);
    for (let k = 0; k < Math.min(parts, 200); k++) await db.doc(`fc/${f}.${k}`).delete().catch(() => {});
    if (typeof rec?.asset === "string") await assets?.delete(rec.asset).catch(() => {});
    await ref.delete().catch(() => {});
    files++;
  }
  return { buckets: gone.size, files };
}

/**
 * Delete a group with everything in it: its messages, the files shared there,
 * then the group itself (last, so a run that stops halfway can be repeated).
 */
export async function deleteGroup(db: DB, conv: string, assets?: AssetsCap | null): Promise<{ buckets: number; files: number }> {
  const mine = (await allBuckets(db)).filter((d) => d.b.conv === conv);
  const files = new Set(filesIn(mine.map((d) => d.b)));
  const recs = await db.collection("f").get().catch(() => null);
  for (const d of recs?.docs ?? []) if ((d.data() as { conv?: unknown } | undefined)?.conv === conv) files.add(d.id);
  for (const f of files) {
    const ref = db.doc(`f/${f}`);
    const rec = (await ref.get().catch(() => null))?.data() as { parts?: unknown; conv?: unknown; asset?: unknown } | undefined;
    // A file record names its chat; one that belongs to another chat stays.
    if (rec && rec.conv !== conv) continue;
    const parts = Number(rec?.parts ?? 0);
    for (let k = 0; k < Math.min(parts, 200); k++) await db.doc(`fc/${f}.${k}`).delete().catch(() => {});
    if (typeof rec?.asset === "string") await assets?.delete(rec.asset).catch(() => {});
    await ref.delete().catch(() => {});
  }
  for (const d of mine) await db.doc(`b/${d.id}`).delete();
  await db.doc(`conv/${conv}`).delete();
  return { buckets: mine.length, files: files.size };
}
