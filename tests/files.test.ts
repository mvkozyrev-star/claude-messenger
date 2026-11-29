import { describe, expect, it } from "vitest";
import { crc32, zipOne } from "../src/app/files";

describe("one-file zip", () => {
  it("computes the standard CRC-32", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
  });
  it("writes a stored zip with the file inside", async () => {
    const data = new TextEncoder().encode("hello");
    const z = new Uint8Array(await (await zipOne("a.bin", data)).arrayBuffer());
    expect(z.length).toBe(30 + 5 + 5 + 46 + 5 + 22);
    expect(new DataView(z.buffer).getUint32(0, true)).toBe(0x04034b50);
    expect(new TextDecoder().decode(z.subarray(35, 40))).toBe("hello");
  });
});
