// Appens PDF-moduler som data-URL:er, för prov som laddar källkoden utan bygge.
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import ts from "typescript";

const require = createRequire(import.meta.url);
const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
export const packageUrl = (name) => pathToFileURL(require.resolve(name)).href;
export function dataUrl(source) {
  const { outputText } = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } });
  return `data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`;
}
const replaceImports = (source, urls) => Object.entries(urls).reduce((text, [name, url]) => text.replaceAll(`"${name}"`, JSON.stringify(url)), source);

const pdfTextUrl = dataUrl(await read("supabase/functions/_shared/pdf-text.ts"));
const pdfFontUrl = dataUrl(replaceImports(await read("src/lib/pdf-font.ts"), {
  "../../supabase/functions/_shared/pdf-font": dataUrl(await read("supabase/functions/_shared/pdf-font.ts")),
  "../../supabase/functions/_shared/pdf-text": pdfTextUrl,
  "@pdf-lib/fontkit": packageUrl("@pdf-lib/fontkit"),
}));

/** Laddar en modul under `src/` som ritar PDF. `urls` pekar ut dess övriga importer. */
export async function importPdfModule(path, urls = {}) {
  return import(dataUrl(replaceImports(await read(path), {
    "../../../supabase/functions/_shared/pdf-text": pdfTextUrl, "../pdf-font": pdfFontUrl, "@/lib/pdf-font": pdfFontUrl,
    "pdf-lib": packageUrl("pdf-lib"), "@pdf-lib/upng": packageUrl("@pdf-lib/upng"), ...urls,
  })));
}
