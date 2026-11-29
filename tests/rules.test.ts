import { describe, expect, it } from "vitest";
import { DB_RULES, allowed, required } from "../src/platform/manifest";

const me = "u_me";
const w = (path: string, level: "view" | "interact" | "admin" | "owner") => allowed(DB_RULES, path, "write", me, level);
const r = (path: string, level: "view" | "interact" | "admin" | "owner") => allowed(DB_RULES, path, "read", me, level);

describe("db rules model", () => {
  it("members write their own buckets but not someone else's", () => {
    expect(w("msg/u_me/b/c_1~2026-W48", "interact")).toBe(true);
    expect(w("msg/u_other/b/c_1~2026-W48", "interact")).toBe(false);
    expect(w("msg/u_other/b/c_1~2026-W48", "admin")).toBe(true);
  });

  it("everyone at interact reads every bucket; viewers read nothing", () => {
    expect(r("msg/u_other/b/c_1~2026-W48", "interact")).toBe(true);
    expect(r("msg/u_other/b/c_1~2026-W48", "view")).toBe(false);
  });

  it("channels and workspace are admin-write", () => {
    expect(w("channels/c_1", "interact")).toBe(false);
    expect(w("channels/c_1", "admin")).toBe(true);
    expect(w("ws/main", "interact")).toBe(false);
  });

  it("own subtrees under members, keys, dms", () => {
    for (const p of ["members/u_me", "members/u_me/p/profile", "keys/u_me/k/pub", "dms/u_me/d/dm_1"]) expect(w(p, "interact")).toBe(true);
    for (const p of ["members/u_x/p/profile", "keys/u_x/k/pub", "dms/u_x/d/dm_1"]) expect(w(p, "interact")).toBe(false);
  });

  it("data/users is private, even from the owner", () => {
    expect(w("data/users/u_me/state", "interact")).toBe(true);
    expect(r("data/users/u_me/keys", "interact")).toBe(true);
    expect(r("data/users/u_x/keys", "owner")).toBe(false);
    expect(required(DB_RULES, "data/users/u_x/keys", "read", me)).toBe("self");
  });

  it("inbox and audit are admin-write", () => {
    expect(w("inbox/i1", "interact")).toBe(false);
    expect(w("audit/2026-11", "admin")).toBe(true);
  });
});
