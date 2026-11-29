import { describe, expect, it } from "vitest";
import { matches, parseQuery } from "../src/app/search";
import type { Msg } from "../src/app/model";

const msg = (text: string, extra: Partial<Msg> = {}): Msg => ({ by: "u_a", t: 1, st: 1, text, ...extra });

describe("search", () => {
  it("parses filters and quoted names", () => {
    const q = parseQuery('budget in:#team from:"Ann Lee" has:file');
    expect(q).toMatchObject({ terms: ["budget"], inChat: "team", from: "ann lee", hasFile: true });
  });

  it("needs every word, ignoring case and accents", () => {
    const q = parseQuery("CAFE menu");
    expect(matches(q, msg("The café menu is up"), "The café menu is up", "team", "Ann")).toBe(true);
    expect(matches(q, msg("The café is up"), "The café is up", "team", "Ann")).toBe(false);
  });

  it("filters by chat, person, files and Claude links", () => {
    const m = msg("see https://claude.ai/share/abc");
    expect(matches(parseQuery("in:tea"), m, m.text, "team", "Ann")).toBe(true);
    expect(matches(parseQuery("in:other"), m, m.text, "team", "Ann")).toBe(false);
    expect(matches(parseQuery("from:@ann"), m, m.text, "team", "Ann Lee")).toBe(true);
    expect(matches(parseQuery("has:claude-link"), m, m.text, "team", "Ann")).toBe(true);
    expect(matches(parseQuery("has:file"), m, m.text, "team", "Ann")).toBe(false);
  });

  it("finds file names and skips deleted messages", () => {
    const f = msg("", { file: { id: "f1", name: "report.pdf", mime: "application/pdf", size: 1, parts: 1 } });
    expect(matches(parseQuery("report"), f, "", "team", "Ann")).toBe(true);
    expect(matches(parseQuery("x"), msg("x", { del: true }), "x", "team", "Ann")).toBe(false);
  });
});
