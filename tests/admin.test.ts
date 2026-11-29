import { describe, expect, it } from "vitest";
import { auditMonth, buildExport, dayStart, exportMarkdown, filesIn, staleBuckets } from "../src/app/admin";
import type { Bucket, Conv } from "../src/app/model";

const DAY = 86_400_000;
const now = Date.parse("2026-11-28T12:00:00Z");
const bucket = (conv: string, sts: number[], file?: string): Bucket => ({
  conv,
  wk: "2026-W01",
  n: 1,
  msgs: Object.fromEntries(
    sts.map((st, i) => [`m${conv}${i}`, { by: "u_a", t: st, st, text: `hello ${i}`, ...(file && i === 0 ? { file: { id: file, name: "a.txt", mime: "text/plain", size: 3, parts: 1 } } : {}) }]),
  ),
});

describe("admin helpers", () => {
  it("retention only picks pages whose newest message is older than the cutoff", () => {
    const docs = [
      { id: "old", b: bucket("c1", [now - 100 * DAY, now - 95 * DAY]) },
      { id: "mixed", b: bucket("c1", [now - 100 * DAY, now - 10 * DAY]) },
      { id: "new", b: bucket("c2", [now - DAY]) },
    ];
    expect(staleBuckets(docs, 90, now)).toEqual(["old"]);
    expect(staleBuckets(docs, 5, now).sort()).toEqual(["mixed", "old"]);
  });

  it("finds files that messages point to", () => {
    expect([...filesIn([bucket("c1", [1], "f1"), bucket("c2", [1])])]).toEqual(["f1"]);
  });

  it("audit month and day parsing", () => {
    expect(auditMonth(now)).toBe("2026-11");
    expect(dayStart("2026-11-01")).toBe(Date.parse("2026-11-01T00:00:00Z"));
    expect(dayStart("")).toBeNaN();
  });

  it("exports picked chats in range as valid JSON and Markdown", () => {
    const chats: Conv[] = [{ id: "c1", kind: "group", name: "Book club", members: ["u_a"], createdBy: "u_a", createdAt: 0 }];
    const bs = [bucket("c1", [now - 40 * DAY, now - 5 * DAY]), bucket("c2", [now - 5 * DAY])];
    bs[0]!.msgs["enc1"] = { by: "u_a", t: now - 4 * DAY, st: now - 4 * DAY, text: "", enc: { v: 1, iv: "x", ct: "y", keys: {} } as never };
    const x = buildExport(chats, bs, now - 30 * DAY, now, () => "Ann", (c) => c.name, () => null, now);
    expect(x.messages.map((m) => m.text)).toEqual(["hello 1", "[encrypted; this device has no key for it]"]);
    expect(JSON.parse(JSON.stringify(x)).chats[0].name).toBe("Book club");
    const md = exportMarkdown(x);
    expect(md).toContain("## # Book club");
    expect(md).toContain("**Ann**");
  });
});

import { SharedStore, ShimDb } from "../src/platform/shim/memdb";
import { DB_RULES } from "../src/platform/manifest";
import { deleteGroup } from "../src/app/admin";

describe("deleteGroup", () => {
  it("removes the group, its messages and its files, and leaves other chats alone", async () => {
    const db = new ShimDb(new SharedStore(), { uid: "u_owner", level: "owner" }, DB_RULES);
    const file = { name: "a.txt", mime: "text/plain", size: 3, parts: 2, by: "u_a" };
    await db.doc("conv/g_gone01").set({ kind: "group", name: "Old", members: ["u_a"], createdBy: "u_a", createdAt: 1 });
    await db.doc("conv/g_keep01").set({ kind: "group", name: "Keep", members: ["u_a"], createdBy: "u_a", createdAt: 1 });
    await db.doc("b/g_gone01.2026-W01.1").set({ ...bucket("g_gone01", [1, 2], "f1") });
    await db.doc("b/g_gone01.2026-W02.1").set({ ...bucket("g_gone01", [3]) });
    await db.doc("b/g_keep01.2026-W01.1").set({ ...bucket("g_keep01", [1], "f2") });
    // f1 was posted in the group; f3 was uploaded there but never posted; f2 belongs to the other group.
    for (const [id, conv] of [["f1", "g_gone01"], ["f3", "g_gone01"], ["f2", "g_keep01"]] as const) {
      await db.doc(`f/${id}`).set({ ...file, conv });
      await db.doc(`fc/${id}.0`).set({ d: "AAA" });
      await db.doc(`fc/${id}.1`).set({ d: "AAA" });
    }
    const done = await deleteGroup(db, "g_gone01");
    expect(done).toEqual({ buckets: 2, files: 2 });
    const ids = async (c: string) => (await db.collection(c).get()).docs.map((d) => d.id).sort();
    expect(await ids("conv")).toEqual(["g_keep01"]);
    expect(await ids("b")).toEqual(["g_keep01.2026-W01.1"]);
    expect(await ids("f")).toEqual(["f2"]);
    expect(await ids("fc")).toEqual(["f2.0", "f2.1"]);
  });
});
