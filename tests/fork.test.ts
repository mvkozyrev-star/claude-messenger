import { describe, expect, it } from "vitest";
import { fingerprint, generateIdentity, generateSigner, gopen, gseal, newGroupKey, seal, sign, verify } from "../src/domain/dmcrypto";
import { parseReq, signedText } from "../src/app/model";
import { assetTypeOf } from "../src/app/files";
import { callKeys, sealSignal, unsealSignal } from "../src/app/incall";

describe("signed posts", () => {
  const post = { type: "post" as const, id: "p1", conv: "g_abcdef", text: "hello", t: 5 };
  it("verifies a signature and refuses a changed post or another key", async () => {
    const a = await generateSigner();
    const b = await generateSigner();
    const s = await sign(signedText("u_a", post), a.priv);
    expect(await verify(signedText("u_a", post), s, a.pub)).toBe(true);
    expect(await verify(signedText("u_a", { ...post, text: "hellO" }), s, a.pub)).toBe(false);
    expect(await verify(signedText("u_b", post), s, a.pub)).toBe(false);
    expect(await verify(signedText("u_a", post), s, b.pub)).toBe(false);
  });
  it("parses a signed post and refuses a malformed signature", async () => {
    expect(parseReq({ ...post, sig: { kid: "k1abcdef", s: "QUJD" } })).not.toBeNull();
    expect(parseReq({ ...post, sig: { kid: "k1abcdef", s: "<script>" } })).toBeNull();
  });
});

describe("group keys", () => {
  it("opens with the same key and version, and refuses another chat or message", async () => {
    const raw = newGroupKey();
    const fp = await fingerprint(raw);
    expect(fp).toMatch(/^[A-Za-z0-9_-]{16}$/);
    const s = await gseal({ text: "line 2 down" }, raw, 1, fp, "roomtalk-group-v1|g_a|m1");
    expect(await gopen(s, raw, "roomtalk-group-v1|g_a|m1")).toEqual({ text: "line 2 down" });
    await expect(gopen(s, raw, "roomtalk-group-v1|g_a|m2")).rejects.toBeTruthy();
    await expect(gopen(s, newGroupKey(), "roomtalk-group-v1|g_a|m1")).rejects.toBeTruthy();
    expect(JSON.stringify(s)).not.toContain("line 2");
  });
  it("parses key, removal and encrypted group post requests", async () => {
    const a = await generateIdentity();
    const part = await seal({ k: "x" }, { "u_a.k1abcdef": a.pub });
    expect(parseReq({ type: "gkey", id: "q1", conv: "g_abcdef", v: 1, fp: "AAAAAAAAAAAAAAAA", part })).not.toBeNull();
    expect(parseReq({ type: "gkey", id: "q1", conv: "g_abcdef", v: 0, fp: "AAAAAAAAAAAAAAAA", part })).toBeNull();
    expect(parseReq({ type: "rmm", id: "q2", conv: "g_abcdef", uid: "u_b" })).not.toBeNull();
    expect(parseReq({ type: "rmm", id: "q2", conv: "g_abcdef", uid: "bad uid!" })).toBeNull();
    const raw = newGroupKey();
    const genc = await gseal({ text: "hi" }, raw, 1, await fingerprint(raw), "x");
    expect(parseReq({ type: "post", id: "p2", conv: "g_abcdef", text: "", t: 1, genc })).not.toBeNull();
    expect(parseReq({ type: "post", id: "p2", conv: "g_abcdef", text: "plain too", t: 1, genc })).toBeNull();
  });
});

describe("asset types", () => {
  it("keeps a type only when the name and the browser agree", () => {
    expect(assetTypeOf("photo.PNG", "image/png")).toBe("image/png");
    expect(assetTypeOf("report.pdf", "")).toBe("application/pdf");
    expect(assetTypeOf("tool.exe", "application/octet-stream")).toBeNull();
    expect(assetTypeOf("fake.png", "text/html")).toBeNull();
  });
});

describe("in-app call setup", () => {
  it("seals like the call page and opens only with the same link", async () => {
    const a = await callKeys("abcdefghijklmnop1234");
    const b = await callKeys("zzzzzzzzzzzzzzzz9999");
    expect(a.tag).toMatch(/^[0-9a-f]{24}$/);
    const s = await sealSignal({ t: "hello", from: "me" }, a.key);
    expect(await unsealSignal(s, a.key)).toEqual({ t: "hello", from: "me" });
    await expect(unsealSignal(s, b.key)).rejects.toBeTruthy();
  });
});

import { cleanRelay, cleanRelays, relayFragment, splitUrls } from "../src/app/relays";

describe("call relays", () => {
  it("keeps good relays and drops bad ones", () => {
    expect(cleanRelay({ name: "Metered", urls: ["turn:global.relay.metered.ca:80", "stun:x.org:3478", "turns:global.relay.metered.ca:443?transport=tcp"], username: "u", credential: "p" })).toEqual({
      name: "Metered",
      urls: ["turn:global.relay.metered.ca:80", "turns:global.relay.metered.ca:443?transport=tcp"],
      username: "u",
      credential: "p",
    });
    expect(cleanRelay({ name: "M", credentialsUrl: "https://app.metered.live/api/v1/turn/credentials?apiKey=abc" })).not.toBeNull();
    expect(cleanRelay({ name: "M", credentialsUrl: "http://app.metered.live/x" })).toBeNull();
    expect(cleanRelay({ name: "M", urls: "turn:a.org:3478", username: "u" })).toBeNull();
    expect(cleanRelay({ name: "", urls: "turn:a.org:3478", username: "u", credential: "p" })).toBeNull();
    expect(cleanRelays(Array.from({ length: 12 }, (_, i) => ({ name: `r${i}`, urls: "turn:a.org:3478", username: "u", credential: "p" })))).toHaveLength(8);
  });
  it("splits addresses and makes a link-safe fragment", () => {
    expect(splitUrls("turn:a.org:80, turns:a.org:443?transport=tcp\nturn:b.org:3478")).toHaveLength(3);
    const list = [{ name: "Xirsys ü", urls: ["turn:a.org:3478"], username: "u+/=", credential: "p" }];
    const t = relayFragment(list);
    expect(t).toMatch(/^[A-Za-z0-9_-]+$/);
    const b = t.replace(/-/g, "+").replace(/_/g, "/");
    const back = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(b + "===".slice((b.length + 3) % 4)), (c) => c.charCodeAt(0))));
    expect(back).toEqual(list);
    expect(relayFragment([])).toBe("");
  });
});
