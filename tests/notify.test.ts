import { describe, expect, it } from "vitest";
import { cleanPrefs, inQuiet, modeOf, shouldNotify, type NotifyPrefs } from "../src/app/notify";

const at = (h: number, m = 0) => new Date(2026, 10, 28, h, m);
const base = (): NotifyPrefs => cleanPrefs({});

describe("notification settings", () => {
  it("defaults: DMs all, groups mentions", () => {
    const p = base();
    expect(modeOf(p, "dm-a-b", "dm")).toBe("all");
    expect(modeOf(p, "g_1", "group")).toBe("mentions");
    expect(shouldNotify(p, "g_1", "group", false, at(12))).toBe(false);
    expect(shouldNotify(p, "g_1", "group", true, at(12))).toBe(true);
    expect(shouldNotify(p, "dm-a-b", "dm", false, at(12))).toBe(true);
  });

  it("mute never notifies, even for mentions", () => {
    const p = cleanPrefs({ chats: { g_1: "mute", "dm-a-b": "mute" } });
    expect(shouldNotify(p, "g_1", "group", true, at(12))).toBe(false);
    expect(shouldNotify(p, "dm-a-b", "dm", true, at(12))).toBe(false);
  });

  it("quiet hours over midnight", () => {
    const q = { on: true, from: "22:00", to: "07:00", mentions: false };
    expect(inQuiet(q, at(23))).toBe(true);
    expect(inQuiet(q, at(3))).toBe(true);
    expect(inQuiet(q, at(7))).toBe(false);
    expect(inQuiet(q, at(21, 59))).toBe(false);
    expect(inQuiet({ ...q, on: false }, at(23))).toBe(false);
  });

  it("quiet hours within a day, and letting mentions through", () => {
    const p = cleanPrefs({ chats: { g_1: "all" }, quiet: { on: true, from: "12:00", to: "13:30", mentions: true } });
    expect(shouldNotify(p, "g_1", "group", false, at(12, 15))).toBe(false);
    expect(shouldNotify(p, "g_1", "group", true, at(12, 15))).toBe(true);
    expect(shouldNotify(p, "g_1", "group", false, at(13, 30))).toBe(true);
  });

  it("cleans bad stored values", () => {
    const p = cleanPrefs({ chats: { g_1: "loud", g_2: "all" }, quiet: { on: "yes", from: "25:00", to: "7" } });
    expect(p.chats).toEqual({ g_2: "all" });
    expect(p.quiet).toEqual({ on: false, from: "22:00", to: "07:00", mentions: false });
    expect(cleanPrefs(null).chats).toEqual({});
  });
});
