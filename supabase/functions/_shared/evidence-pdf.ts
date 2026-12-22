import fontkit from "npm:@pdf-lib/fontkit@1.1.1";
import { PDFDocument, rgb } from "npm:pdf-lib@1.17.1";
import { unicodeFontBold, unicodeFontRegular } from "./pdf-font.ts";
import { embedUnicodeFont, pdfText, wrapPdfText } from "./pdf-text.ts";

const fonts = { fontkit, regular: unicodeFontRegular, bold: unicodeFontBold };
const PAGE = { width: 595.28, height: 841.89, margin: 50 };

/**
 * Bevispaketets läsbara PDF.
 *
 * Den skrevs tidigare för hand, med UTF-8 i ett typsnitt som läser en byte per
 * tecken: "Sälj" blev "Sˆ⁄lj" i det kunden fick. Långa rader rann ut över kanten
 * och allt efter rad 62 togs bort. Samma innehåll ger samma bytes, så att ett
 * omtag av jobbet ger samma dokument.
 */
export async function createEvidencePdf(title: string, sections: Array<{ heading: string; text: string }>, createdAt: Date) {
  const pdf = await PDFDocument.create({ updateMetadata: false });
  pdf.setTitle(title);
  pdf.setCreationDate(createdAt);
  pdf.setModificationDate(createdAt);
  const font = await embedUnicodeFont(pdf, fonts);
  const bold = await embedUnicodeFont(pdf, fonts, "bold");
  const supported = new Set(font.getCharacterSet());
  // Ett bevis får inte utebli för ett tecken typsnittet saknar, och inte dölja det:
  // en emoji i kundens namn skrivs som sin kod.
  const printable = (value: string) => [...pdfText(value)].map((character) => {
    const code = character.codePointAt(0)!;
    return character === "\n" || supported.has(code) ? character : `[U+${code.toString(16).toUpperCase().padStart(4, "0")}]`;
  }).join("");

  let page = pdf.addPage([PAGE.width, PAGE.height]);
  let y = PAGE.height - PAGE.margin;
  const write = (value: string, size: number, face = font) => {
    for (const line of wrapPdfText(printable(value), face, size, PAGE.width - PAGE.margin * 2)) {
      if (y < PAGE.margin) { page = pdf.addPage([PAGE.width, PAGE.height]); y = PAGE.height - PAGE.margin; }
      page.drawText(line, { x: PAGE.margin, y, size, font: face, color: rgb(0, 0, 0) });
      y -= size * 1.4;
    }
  };
  write(title, 16, bold);
  for (const section of sections) {
    y -= 10;
    write(section.heading, 10, bold);
    write(section.text, 10);
  }
  return pdf.save({ useObjectStreams: false });
}
