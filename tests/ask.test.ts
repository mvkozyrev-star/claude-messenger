import { describe, expect, it } from "vitest";
import { ANSWER_CHARS, answerText, buildPrompt, callsClaude, capItems, type AskItem } from "../src/app/ask";

const item = (name: string, text: string): AskItem => ({ name, text });

describe("ask Claude", () => {
  it("spots @Claude as a word only", () => {
    expect(callsClaude("@Claude what do you think?")).toBe(true);
    expect(callsClaude("thanks (@claude)")).toBe(true);
    expect(callsClaude("mail me at x@claude.example")).toBe(false);
    expect(callsClaude("@Claudette hi")).toBe(false);
  });

  it("keeps the newest messages within the budget", () => {
    const many = Array.from({ length: 20 }, (_, i) => item("Ann", `message ${i}`));
    const kept = capItems(many);
    expect(kept.length).toBe(8);
    expect(kept[7]!.text).toBe("message 19");
    const big = Array.from({ length: 8 }, (_, i) => item("Ann", `${i}`.repeat(1500)));
    expect(capItems(big).length).toBeLessThanOrEqual(5);
  });

  it("a message ask sends just that message", () => {
    const p = buildPrompt({ chat: "Book club", asker: "Ann", question: "Summarize", items: [item("Ben", "first"), item("Ben", "second")], mode: "message" });
    expect(p).toContain("Ben: second");
    expect(p).not.toContain("first");
    expect(p).toContain("Ann asks: Summarize");
  });

  it("caps the posted answer", () => {
    const a = answerText("What?", "x".repeat(5000));
    expect(a.startsWith("> What?\n\n")).toBe(true);
    expect(a.length).toBeLessThanOrEqual(ANSWER_CHARS + 20);
  });
});

describe("catch me up", () => {
  it("caps how much it reads", async () => {
    const { buildCatchUp, CATCHUP_MAX_ITEMS } = await import("../src/app/ask");
    const many = Array.from({ length: 300 }, (_, i) => item("Ann", `note ${i} ` + "y".repeat(100)));
    const r = buildCatchUp({ chat: "Book club", asker: "Ben", items: many, since: "unread" });
    expect(r.count).toBeLessThanOrEqual(CATCHUP_MAX_ITEMS);
    expect(r.prompt).toContain("note 299");
    expect(r.prompt).not.toContain("note 0 ");
    expect(r.prompt.length).toBeLessThan(27000);
  });
});
