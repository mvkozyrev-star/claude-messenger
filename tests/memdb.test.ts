import { describe, expect, it } from "vitest";
import { SharedStore, ShimDb } from "../src/platform/shim/memdb";
import { DB_RULES } from "../src/platform/manifest";
import { createPlatform } from "../src/platform/platform";
import { bucketId, emptyBucket } from "../src/domain/buckets";
import type { Caps } from "../src/platform/runtime";

function two() {
  const store = new SharedStore();
  return {
    store,
    alice: new ShimDb(store, { uid: "u_alice", level: "owner" }, DB_RULES),
    bob: new ShimDb(store, { uid: "u_bob", level: "interact" }, DB_RULES),
  };
}

const caps = (db: ShimDb): Caps => ({ db, user: null, room: null, assets: null, sample: null, downloads: null, desktop: null, dictation: null, tts: null, mcp: null });

describe("shim db", () => {
  it("enforces path grammar", () => {
    const { bob } = two();
    expect(() => bob.doc("msg/u_bob")).not.toThrow();
    expect(() => bob.doc("msg")).toThrow(TypeError);
    expect(() => bob.collection("msg/u_bob")).toThrow(TypeError);
    expect(() => bob.doc("a b/c")).toThrow(TypeError);
  });

  it("refuses writes the rules forbid, with invalid_argument", async () => {
    const { bob } = two();
    await expect(bob.doc("channels/c_1").set({ name: "x" })).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(bob.doc("msg/u_alice/b/x~2026-W48").set({ ch: "x" })).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(bob.doc("msg/u_bob/b/x~2026-W48").set({ ch: "x" })).resolves.toBeUndefined();
  });

  it("hides another viewer's private subtree", async () => {
    const { alice, bob } = two();
    await bob.doc("data/users/u_bob/keys").set({ privJwk: { k: 1 } });
    expect((await alice.doc("data/users/u_bob/keys").get()).exists).toBe(false);
    expect((await bob.doc("data/users/u_bob/keys").get()).exists).toBe(true);
  });

  it("rejects documents over 256 KiB", async () => {
    const { bob } = two();
    await expect(bob.doc("msg/u_bob/b/big~2026-W48").set({ pad: "x".repeat(257 * 1024) })).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("delivers another member's write live", async () => {
    const { alice, bob } = two();
    const seen: number[] = [];
    const un = alice.collection("msg/u_bob/b").onSnapshot((s) => seen.push(s.size));
    await bob.doc("msg/u_bob/b/c~2026-W48").set({ ch: "c", wk: "2026-W48" });
    await new Promise((r) => setTimeout(r, 5));
    un();
    expect(seen.at(-1)).toBe(1);
  });

  it("two members posting in the same second both survive", async () => {
    const { alice, bob } = two();
    const pa = createPlatform(caps(alice));
    const pb = createPlatform(caps(bob));
    const id = bucketId("c_gen", "2026-W48");
    const ba = emptyBucket("c_gen", "2026-W48");
    ba.msgs["01A"] = { t: 1, text: "from alice" };
    const bb = emptyBucket("c_gen", "2026-W48");
    bb.msgs["01B"] = { t: 1, text: "from bob" };
    await Promise.all([pa.store.writeBucket("u_alice", id, ba), pb.store.writeBucket("u_bob", id, bb)]);
    const all = [...(await pa.store.loadMemberBuckets("u_alice", "2026-W01", "2026-W53")), ...(await pa.store.loadMemberBuckets("u_bob", "2026-W01", "2026-W53"))];
    expect(all.flatMap((b) => Object.values(b.msgs).map((m) => m.text)).sort()).toEqual(["from alice", "from bob"]);
  });

  it("stops at 64 subscriptions", async () => {
    const { bob } = two();
    const errs: string[] = [];
    for (let i = 0; i < 65; i++) bob.doc(`msg/u_bob/b/s${i}~2026-W48`).onSnapshot(() => {}, (e) => errs.push(e.code));
    await new Promise((r) => setTimeout(r, 1));
    expect(errs).toEqual(["resource_exhausted"]);
  });
});
