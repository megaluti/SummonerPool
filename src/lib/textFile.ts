export const MAX_LIST_FILE_BYTES = 256 * 1024;

/**
 * Reads an uploaded card list. Only small UTF-8 `.txt` files are accepted;
 * invalid UTF-8 is rejected instead of being silently mangled. TextDecoder
 * drops a UTF-8 BOM (the parser also strips one from pasted text).
 */
export async function readListFile(file: Pick<File, "name" | "type" | "size" | "arrayBuffer">): Promise<string> {
  const isTxt = /\.txt$/i.test(file.name);
  if (!isTxt || (file.type && file.type !== "text/plain")) throw new Error("Upload a plain-text .txt file.");
  if (file.size > MAX_LIST_FILE_BYTES) throw new Error(`The file is larger than ${MAX_LIST_FILE_BYTES / 1024} KB.`);
  const bytes = new Uint8Array(await file.arrayBuffer());
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new Error("The file is not valid UTF-8 text.");
  }
}

export function downloadText(filename: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
