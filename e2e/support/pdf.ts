// Texten i ett dokument som det ser ut för den som öppnar det.
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { db, must } from "./services";

export async function pdfTextOf(bytes: Uint8Array) {
  const task = getDocument({ data: new Uint8Array(bytes), verbosity: 0 });
  const pdf = await task.promise;
  const pages = await Promise.all(Array.from({ length: pdf.numPages }, async (_, index) => (await (await pdf.getPage(index + 1)).getTextContent()).items));
  await task.destroy();
  return pages.flat().map((item) => "str" in item ? item.str + (item.hasEOL ? " " : "") : "").join("").replace(/\s+/g, " ");
}

/** Det sparade avtalsdokumentet av en viss typ, läst som text. */
export async function documentText(contractId: string, type: string) {
  const [document] = await must(db.from("contract_documents").select("storage_path").eq("contract_id", contractId).eq("document_type", type).order("created_at", { ascending: false }).limit(1));
  const { data, error } = await db.storage.from("contract-documents").download(document.storage_path);
  if (error) throw error;
  return pdfTextOf(new Uint8Array(await data.arrayBuffer()));
}
