import { describe, expect, it } from "vitest";
import { answerText, buildPrompt } from "../src/app/ask";
import { cleanSeen, parseReq, SEEN_MAX } from "../src/app/model";

describe("delivered and read receipts", () => {
  it("takes a well-formed receipt request", () => {
    const r = parseReq({ type: "seen", id: "01ABC", d: { g_abc123: 5 }, r: {} });
    expect(r?.type).toBe("seen");
  });
  it("refuses bad or oversized maps", () => {
    expect(parseReq({ type: "seen", id: "01ABC", d: { "bad id!": 5 }, r: {} })).toBeNull();
    expect(parseReq({ type: "seen", id: "01ABC", d: { g_abc123: "5" }, r: {} })).toBeNull();
    expect(parseReq({ type: "seen", id: "01ABC", d: [], r: {} })).toBeNull();
    const many = Object.fromEntries(Array.from({ length: SEEN_MAX + 1 }, (_, i) => [`g_${i}aaaaaa`, i]));
    expect(parseReq({ type: "seen", id: "01ABC", d: many, r: {} })).toBeNull();
    expect(cleanSeen({ a: -1 })).toBeNull();
  });
});

describe("one answer from Claude", () => {
  it("can leave the question out when room is short", () => {
    expect(answerText("What?", "Yes.", false)).toBe("Yes.");
    expect(answerText("What?", "Yes.")).toBe("> What?\n\nYes.");
  });
  it("tells Claude how long the reply may be", () => {
    const p = buildPrompt({ chat: "x", asker: "Ann", question: "q", items: [{ name: "Ann", text: "hi" }], mode: "recent", maxChars: 420 });
    expect(p).toContain("under 420 characters");
  });
});
describe("talking to Claude", () => {
  it("makes an answer fit for reading aloud", async () => {
    const { speakable } = await import("../src/app/ask");
    const t = speakable("## Plan\n- **Ship** on `Friday`\n- See [the doc](https://example.com/x) and https://example.com/y\n```js\ncode()\n```");
    expect(t).not.toMatch(/[*`#\[\]]/);
    expect(t).toContain("Ship on Friday");
    expect(t).toContain("the doc");
    expect(t).not.toContain("example.com");
    expect(speakable("word ".repeat(1000)).length).toBeLessThanOrEqual(1901);
  });
  it("asks for a spoken reply", () => {
    const p = buildPrompt({ chat: "x", asker: "Ann", question: "q", items: [{ name: "Ann", text: "hi" }], mode: "recent", spoken: true });
    expect(p).toContain("read aloud");
  });
});
