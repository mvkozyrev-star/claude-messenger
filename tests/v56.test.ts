import { describe, expect, it } from "vitest";
import { answerText, buildCallPrompt, buildCallSummary, buildPrompt, cleanLines, transcriptText } from "../src/app/ask";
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

describe("Claude in a call", () => {
  it("cleans and caps transcript lines, keeping the newest", () => {
    const raw = [{ who: "Ann", text: "first" }, { who: 5, text: "x" }, { who: "Ben", text: "  " }, ...Array.from({ length: 300 }, (_, i) => ({ who: "Ben", text: `line ${i} ` + "z".repeat(100) }))];
    const l = cleanLines(raw);
    expect(l.length).toBeGreaterThan(0);
    expect(l.length).toBeLessThanOrEqual(200);
    expect(l[l.length - 1]!.text.startsWith("line 299")).toBe(true);
    expect(l.every((x) => x.who === "Ben" || x.who === "Ann")).toBe(true);
    expect(cleanLines("nope")).toEqual([]);
  });
  it("builds a call prompt with the transcript as data", () => {
    const p = buildCallPrompt({ chat: "Team", asker: "Ann", question: "What did we decide?", lines: [{ who: "Ben", text: "Ship on Friday" }], people: ["Ann", "Ben"] });
    expect(p).toContain("Ben: Ship on Friday");
    expect(p).toContain("Ann asks: What did we decide?");
    expect(p).toContain("stay silent unless someone asks");
    const none = buildCallPrompt({ chat: "Team", asker: "Ann", question: "Hi", lines: [], people: [] });
    expect(none).toContain("no transcript");
  });
  it("summary and transcript file", () => {
    expect(buildCallSummary({ chat: "Team", asker: "Ann", lines: [{ who: "Ben", text: "ok" }] })).toContain("Ben: ok");
    const t = transcriptText("Call", [{ who: "Ben", text: "ok", t: 0 }, { who: "Ann", text: "yes" }]);
    expect(t).toContain("Ben: ok");
    expect(t).toContain("Ann: yes");
  });
});
