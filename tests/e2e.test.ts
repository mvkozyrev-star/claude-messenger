import { describe, expect, it } from "vitest";
import { generateIdentity, seal, open } from "../src/domain/dmcrypto";
import { isSealed, isPubJwk, parseReq } from "../src/app/model";
import { splitForSeal, SEALED_BYTES } from "../src/app/e2e";

describe("encrypted DMs", () => {
  it("seals for each device and validates the shape", async () => {
    const a = await generateIdentity();
    const b = await generateIdentity();
    const pub = (k: JsonWebKey) => ({ kty: "EC", crv: "P-256", x: k.x, y: k.y });
    expect(isPubJwk(pub(a.pub))).toBe(true);
    expect(isPubJwk(a.priv)).toBe(false);
    const s = await seal({ text: "hi there" }, { "u_a.abcdefgh1234": pub(a.pub), "u_b.zyxwvuts9876": pub(b.pub) });
    expect(isSealed(s)).toBe(true);
    expect(await open(s, "u_b.zyxwvuts9876", b.priv)).toEqual({ text: "hi there" });
    await expect(open(s, "u_b.zyxwvuts9876", a.priv)).rejects.toBeTruthy();
    const req = { type: "post", id: "01ABC", conv: "dm-u_a-u_b", text: "", t: 1, enc: s };
    expect(parseReq(req)).not.toBeNull();
    expect(parseReq({ ...req, text: "leak" })).toBeNull();
    expect(parseReq({ ...req, enc: { ...s, keys: {} } })).toBeNull();
    expect(JSON.stringify(req).length).toBeLessThan(4096);
  });

  it("splits long text by bytes and keeps requests under 4 KiB", async () => {
    const text = "Привет, ".repeat(400);
    const parts = splitForSeal(text);
    expect(parts.join("")).toBe(text);
    for (const p of parts) expect(new TextEncoder().encode(p).length).toBeLessThanOrEqual(SEALED_BYTES);
    const keys: Record<string, JsonWebKey> = {};
    for (let i = 0; i < 8; i++) {
      const k = await generateIdentity();
      keys[`u_${"x".repeat(40)}${i % 2}.dev${String(i).padStart(9, "0")}`] = { kty: "EC", crv: "P-256", x: k.pub.x, y: k.pub.y };
    }
    const s = await seal({ text: parts[0] }, keys);
    const req = { type: "post", id: "01ABCDEFGHJKMNPQRSTVWXYZ01", conv: "dm-" + "x".repeat(90), text: "", t: Date.now(), thr: "01ABCDEFGHJKMNPQRSTVWXYZ02", enc: s };
    expect(isSealed(s)).toBe(true);
    expect(new TextEncoder().encode(JSON.stringify({ out: [req], relay: false, conv: req.conv, typing: null, ts: 1 })).length).toBeLessThan(4096);
  });
});
