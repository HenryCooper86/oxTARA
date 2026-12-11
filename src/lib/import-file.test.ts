import { describe, expect, it } from "vitest";
import { loadImportDocument, IMPORT_FILE_MAX_BYTES } from "./import-file";

describe("loadImportDocument", () => {
  it("returns the text of a picked JSON file and asks for json only, within the importer size limit", async () => {
    let args: unknown[] = [];
    const result = await loadImportDocument(async (...a) => { args = a; return { name: "bom.json", text: "{\"bomFormat\":\"CycloneDX\"}" }; });
    expect(result).toEqual({ name: "bom.json", text: "{\"bomFormat\":\"CycloneDX\"}" });
    expect(args).toEqual(["JSON document", ["json"], IMPORT_FILE_MAX_BYTES]);
  });
  it("returns null when the dialog is cancelled", async () => {
    expect(await loadImportDocument(async () => null)).toBeNull();
  });
  it("rejects non-JSON and empty files with a readable message", async () => {
    await expect(loadImportDocument(async () => ({ name: "bom.xml", text: "<bom/>" }))).rejects.toThrow("not a .json file");
    await expect(loadImportDocument(async () => ({ name: "bom.json", text: "  " }))).rejects.toThrow("empty");
  });
  it("passes read failures such as an oversized file through", async () => {
    await expect(loadImportDocument(async () => { throw new Error("File exceeds 5120 KiB"); })).rejects.toThrow("File exceeds");
  });
});
