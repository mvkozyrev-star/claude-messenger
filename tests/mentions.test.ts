import { describe, expect, it } from "vitest";
import { activeQuery, fromTokens, toTokens } from "../src/app/mentions";

const people = [
  { uid: "u_ann", name: "Ann" },
  { uid: "u_annie", name: "Ann Lee" },
  { uid: "u_bo", name: "Bo" },
];

describe("mentions", () => {
  it("turns names into tokens, longest name first", () => {
    expect(toTokens("hi @Ann Lee and @Ann, @Bo!", people, false)).toBe("hi @[u_annie] and @[u_ann], @[u_bo]!");
  });

  it("leaves a name that only starts the same word", () => {
    expect(toTokens("@Bob and @Bo", people, false)).toBe("@Bob and @[u_bo]");
  });

  it("maps @everyone only in groups", () => {
    expect(toTokens("@everyone look", people, true)).toBe("@[all] look");
    expect(toTokens("@everyone look", people, false)).toBe("@everyone look");
  });

  it("round-trips for editing", () => {
    const names: Record<string, string> = { u_ann: "Ann", u_bo: "Bo" };
    expect(fromTokens("@[u_ann] and @[all]", (u) => names[u] ?? u)).toBe("@Ann and @everyone");
  });

  it("finds the query before the caret", () => {
    expect(activeQuery("hello @An", 9)).toEqual({ start: 6, q: "An" });
    expect(activeQuery("mail@x", 6)).toBeNull();
  });
});
