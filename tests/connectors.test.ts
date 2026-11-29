import { describe, expect, it } from "vitest";
import { addresses, fieldsOf, inputOf } from "../src/app/connectors";

describe("connector forms", () => {
  const schema = {
    type: "object",
    properties: {
      summary: { type: "string" },
      body: { type: "string" },
      count: { type: "integer" },
      allDay: { type: "boolean" },
      to: { type: "array", items: { type: "string" } },
      mode: { type: "string", enum: ["a", "b"] },
      attendees: { type: "array", items: { type: "object" } },
    },
    required: ["summary"],
  };
  it("builds fields from a schema", () => {
    const f = fieldsOf(schema)!;
    expect(f.map((x) => x.type)).toEqual(["text", "long", "number", "bool", "list", "choice", "json"]);
    expect(f[0]!.required).toBe(true);
    expect(fieldsOf({ type: "object" })).toBeNull();
  });
  it("turns values into input", () => {
    const f = fieldsOf(schema)!;
    expect(inputOf(f, {})).toEqual({ bad: "summary is needed." });
    expect(inputOf(f, { summary: "Hi", count: "x" })).toEqual({ bad: "count must be a number." });
    expect(inputOf(f, { summary: "Hi", attendees: "{" })).toHaveProperty("bad");
    expect(inputOf(f, { summary: "Hi", count: "3", allDay: true, to: "a@example.com, b@example.com", attendees: '[{"email":"a@example.com"}]' })).toEqual({
      input: { summary: "Hi", count: 3, allDay: true, to: ["a@example.com", "b@example.com"], attendees: [{ email: "a@example.com" }] },
    });
  });
  it("splits addresses", () => {
    expect(addresses("a@example.com, nope; b@example.org")).toEqual({ ok: ["a@example.com", "b@example.org"], bad: ["nope"] });
  });
});
