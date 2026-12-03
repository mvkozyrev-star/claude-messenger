import { describe, expect, it } from "vitest";
import { MAX_PIC, cleanPic, parseReq } from "../src/app/model";

const tiny = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8U==";

describe("profile pictures (version 64)", () => {
  it("keeps only small base64 image data URLs", () => {
    expect(cleanPic(tiny)).toBe(tiny);
    expect(cleanPic("https://example.com/a.jpg")).toBe("");
    expect(cleanPic("data:image/svg+xml;base64,PHN2Zz4=")).toBe("");
    expect(cleanPic('data:image/png;base64,AAAA"onerror=x')).toBe("");
    expect(cleanPic("data:image/png;base64," + "A".repeat(MAX_PIC))).toBe("");
    expect(cleanPic(42)).toBe("");
  });

  it("accepts a pic request only when picture and source agree", () => {
    expect(parseReq({ type: "pic", id: "01ABC", pic: tiny, from: "claude" })).not.toBeNull();
    expect(parseReq({ type: "pic", id: "01ABC", pic: tiny, from: "own" })).not.toBeNull();
    expect(parseReq({ type: "pic", id: "01ABC", pic: "", from: "off" })).not.toBeNull();
    expect(parseReq({ type: "pic", id: "01ABC", pic: "", from: "own" })).toBeNull();
    expect(parseReq({ type: "pic", id: "01ABC", pic: tiny, from: "off" })).toBeNull();
    expect(parseReq({ type: "pic", id: "01ABC", pic: "https://x/y.png", from: "own" })).toBeNull();
    expect(parseReq({ type: "pic", id: "01ABC", pic: tiny, from: "someone" })).toBeNull();
  });
});
