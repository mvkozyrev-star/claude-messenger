import { describe, expect, it } from "vitest";
import { cleanCard, parseReq } from "../src/app/model";

describe("parseReq", () => {
  const react = { type: "react", id: "r1", conv: "g_abcdef", msg: "m1", wk: "2026-W48", n: 0, emoji: "👍", on: true };

  it("accepts a reaction from the fixed list", () => {
    expect(parseReq(react)).not.toBeNull();
  });

  it("refuses a reaction outside the list or without on", () => {
    expect(parseReq({ ...react, emoji: "<b>" })).toBeNull();
    expect(parseReq({ ...react, on: "yes" })).toBeNull();
  });

  it("accepts a thread reply and refuses a reply to itself", () => {
    const post = { type: "post", id: "p1", conv: "g_abcdef", text: "hi", t: 1 };
    expect(parseReq({ ...post, thr: "m1" })).not.toBeNull();
    expect(parseReq({ ...post, thr: "p1" })).toBeNull();
    expect(parseReq({ ...post, thr: "bad id!" })).toBeNull();
  });
});

describe("cleanCard", () => {
  it("keeps a card whose kind matches the link", () => {
    expect(cleanCard({ url: "https://claude.ai/share/abc", kind: "chat", title: " Plan ", desc: "x" })).toEqual({ url: "https://claude.ai/share/abc", kind: "chat", title: "Plan", desc: "x" });
    expect(cleanCard({ url: "https://claude.ai/artifact/abc", kind: "doc", title: "", desc: "" })?.kind).toBe("doc");
  });
  it("refuses other sites and a kind that doesn't match", () => {
    expect(cleanCard({ url: "https://example.com/share/abc", kind: "chat", title: "", desc: "" })).toBeNull();
    expect(cleanCard({ url: "https://claude.ai/share/abc", kind: "doc", title: "", desc: "" })).toBeNull();
    expect(cleanCard({ url: "javascript:alert(1)", kind: "other", title: "", desc: "" })).toBeNull();
  });
});

import { cleanNick } from "../src/app/model";

describe("names and group deletion requests", () => {
  it("keeps a name to one short line of plain text", () => {
    expect(cleanNick("  Mila \n Okafor\t ")).toBe("Mila Okafor");
    expect(cleanNick("x".repeat(60))).toHaveLength(40);
    expect(cleanNick(7)).toBe("");
  });
  it("checks the shape of rename and delete-group requests", () => {
    expect(parseReq({ type: "nick", id: "n1", uid: "u_mila", name: "Mila" })).not.toBeNull();
    expect(parseReq({ type: "nick", id: "n1", uid: "u_mila", name: "" })).not.toBeNull();
    expect(parseReq({ type: "nick", id: "n1", uid: "bad uid", name: "Mila" })).toBeNull();
    expect(parseReq({ type: "nick", id: "n1", uid: "u_mila", name: "x".repeat(41) })).toBeNull();
    expect(parseReq({ type: "delconv", id: "d1", conv: "g_abcdef" })).not.toBeNull();
    expect(parseReq({ type: "delconv", id: "d1" })).toBeNull();
    expect(parseReq({ type: "hello", id: "h1", name: 5 })).toBeNull();
  });
});

describe("renconv request", () => {
  it("needs a chat id and a name that isn't blank", () => {
    expect(parseReq({ type: "renconv", id: "r1", conv: "g_abcdef", name: "Trivia night" })).not.toBeNull();
    expect(parseReq({ type: "renconv", id: "r1", conv: "g_abcdef", name: "   " })).toBeNull();
    expect(parseReq({ type: "renconv", id: "r1", name: "x" })).toBeNull();
    expect(parseReq({ type: "renconv", id: "r1", conv: "g_abcdef", name: "x".repeat(81) })).toBeNull();
  });
});

describe("Claude in a chat", () => {
  it("checks the add/remove Claude request", () => {
    expect(parseReq({ type: "claude", id: "c1", conv: "g_abcdef", on: true })).not.toBeNull();
    expect(parseReq({ type: "claude", id: "c1", conv: "g_abcdef", on: false })).not.toBeNull();
    expect(parseReq({ type: "claude", id: "c1", conv: "g_abcdef", on: "yes" })).toBeNull();
    expect(parseReq({ type: "claude", id: "c1", on: true })).toBeNull();
  });
  it("lets a new group start with Claude in it, not a direct message", () => {
    const g = { type: "conv", id: "g_abcdefgh", kind: "group", name: "Claude", members: ["u_mila"] };
    expect(parseReq({ ...g, claude: true })).not.toBeNull();
    expect(parseReq({ ...g, claude: "yes" })).toBeNull();
    expect(parseReq({ ...g, kind: "dm", name: "", members: ["u_mila", "u_ivan"], claude: true })).toBeNull();
  });
});
