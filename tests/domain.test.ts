import { describe, expect, it } from "vitest";
import { bucketId, emptyBucket, isoWeek, parseBucketId, weekMinus, wouldOverflow } from "../src/domain/buckets";
import { ulid, ulidTime } from "../src/domain/ids";
import { classifyLink, findLinks } from "../src/domain/links";
import { generateIdentity, open, seal } from "../src/domain/dmcrypto";

describe("weeks and buckets", () => {
  it("computes ISO weeks, including year edges", () => {
    expect(isoWeek(Date.UTC(2026, 10, 28))).toBe("2026-W48");
    expect(isoWeek(Date.UTC(2021, 0, 3))).toBe("2020-W53");
    expect(isoWeek(Date.UTC(2024, 11, 30))).toBe("2025-W01");
  });
  it("steps back weeks across a year", () => {
    expect(weekMinus("2026-W02", 2)).toBe("2025-W52");
    expect(weekMinus("2026-W48", 0)).toBe("2026-W48");
    expect(weekMinus("2026-W48", 26)).toBe("2026-W22");
  });
  it("round-trips bucket ids", () => {
    expect(parseBucketId(bucketId("c_8f2k", "2026-W48"))).toEqual({ ch: "c_8f2k", wk: "2026-W48", n: 1 });
    expect(parseBucketId(bucketId("c_8f2k", "2026-W48", 3))).toEqual({ ch: "c_8f2k", wk: "2026-W48", n: 3 });
  });
  it("flags overflow near 200 KiB", () => {
    const b = emptyBucket("c", "2026-W48");
    expect(wouldOverflow(b, "m", { t: 1, text: "a".repeat(1000) })).toBe(false);
    expect(wouldOverflow(b, "m", { t: 1, text: "a".repeat(210 * 1024) })).toBe(true);
  });
});

describe("ids", () => {
  it("are time-sortable and decode their time", () => {
    const a = ulid(1764345600000);
    const b = ulid(1764345600001);
    expect(a < b).toBe(true);
    expect(ulidTime(a)).toBe(1764345600000);
    expect(a).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
  });
});

describe("Claude links", () => {
  it("classifies by path", () => {
    expect(classifyLink("https://claude.ai/share/0a1b2c3d-1111-2222-3333-444455556666")?.kind).toBe("chat");
    expect(classifyLink("https://claude.ai/artifact/abc123XYZ")?.kind).toBe("artifact");
    expect(classifyLink("https://claude.ai/code/artifact/0a1b2c3d-1111-2222-3333-444455556666")?.kind).toBe("artifact");
    expect(classifyLink("https://claude.ai/chat/0a1b2c3d-1111-2222-3333-444455556666")?.kind).toBe("private-chat");
    expect(classifyLink("https://claude.ai/settings")?.kind).toBe("other");
    expect(classifyLink("http://claude.ai/share/x")).toBeNull();
    expect(classifyLink("https://example.com/share/x")).toBeNull();
  });
  it("finds https links in text", () => {
    expect(findLinks("see https://claude.ai/share/abc, and (https://x.org/a)")).toEqual(["https://claude.ai/share/abc", "https://x.org/a"]);
  });
});

describe("DM crypto", () => {
  it("seals for several recipients and refuses others", async () => {
    const a = await generateIdentity();
    const b = await generateIdentity();
    const c = await generateIdentity();
    const s = await seal({ text: "pump 3 back online" }, { u_a: a.pub, u_b: b.pub });
    expect(await open(s, "u_a", a.priv)).toEqual({ text: "pump 3 back online" });
    expect(await open(s, "u_b", b.priv)).toEqual({ text: "pump 3 back online" });
    await expect(open(s, "u_c", c.priv)).rejects.toThrow();
    // b's wrapped key with c's private key: wrong key must fail.
    await expect(open(s, "u_b", c.priv)).rejects.toBeTruthy();
    expect(JSON.stringify(s)).not.toContain("pump");
  });
});
