import fontkit from "@pdf-lib/fontkit";
import type { PDFDocument } from "pdf-lib";
import { unicodeFontBold, unicodeFontRegular } from "../../supabase/functions/_shared/pdf-font";
import { embedFontFor } from "../../supabase/functions/_shared/pdf-text";

const fonts = { fontkit, regular: unicodeFontRegular, bold: unicodeFontBold };

/** Typsnittet för ett dokument som innehåller `text`; se `embedFontFor`. */
export function embedTextFont(pdf: PDFDocument, text: string, weight: "regular" | "bold" = "regular") {
  return embedFontFor(pdf, fonts, text, weight);
}
