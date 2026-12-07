import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MAX_LIST_FILE_BYTES, readListFile } from "./textFile";

const file = (name: string, bytes: Uint8Array, type = "text/plain") => ({ name, type, size: bytes.length, arrayBuffer: async () => bytes.slice().buffer });

describe("readListFile", () => {
  it("reads the jayceDeck.txt fixture", async () => {
    const bytes = readFileSync(new URL("../../tests/fixtures/jayceDeck.txt", import.meta.url));
    expect(await readListFile(file("jayceDeck.txt", new Uint8Array(bytes)))).toContain("3 Cloud Drake");
  });
  it("accepts a BOM and rejects invalid UTF-8, other types and large files", async () => {
    expect(await readListFile(file("a.txt", new Uint8Array([0xef, 0xbb, 0xbf, 0x31, 0x20, 0x41])))).toBe("1 A");
    await expect(readListFile(file("a.txt", new Uint8Array([0xff, 0xfe, 0x00])))).rejects.toThrow("UTF-8");
    await expect(readListFile(file("a.pdf", new Uint8Array([1]), "application/pdf"))).rejects.toThrow(".txt");
    await expect(readListFile(file("a.txt", new Uint8Array(MAX_LIST_FILE_BYTES + 1)))).rejects.toThrow("larger");
  });
});
