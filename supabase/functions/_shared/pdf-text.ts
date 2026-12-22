// Används av både webbappen (pdf-lib) och Edge-funktionerna (npm:pdf-lib), så
// biblioteken och typsnitten skickas in i stället för att importeras här.
type TextFont = { getCharacterSet(): number[]; widthOfTextAtSize(text: string, size: number): number };
type TextDocument<Font, Fontkit> = {
  registerFontkit(fontkit: Fontkit): void;
  embedFont(font: string, options?: { subset?: boolean }): Promise<Font>;
};
type Weight = "regular" | "bold";
export type UnicodeFonts<Fontkit> = { fontkit: Fontkit; regular: string; bold: string };

export class UnsupportedPdfCharacter extends Error {
  constructor(readonly character: string) {
    super(`Tecknet "${character}" kan inte skrivas i ett dokument. Ta bort det och försök igen.`);
  }
}

/** Texten som den ritas: hopsatta tecken blir ett ("a" + ring = "å") och en tabb blir ett mellanslag. */
export function pdfText(value: string) {
  return value.normalize("NFC").replace(/\r/g, "").replace(/\t/g, " ");
}

const characterSets = new WeakMap<object, Set<number>>();

function firstUnsupported(font: TextFont, text: string) {
  let supported = characterSets.get(font);
  if (!supported) characterSets.set(font, supported = new Set(font.getCharacterSet()));
  for (const character of text) if (character !== "\n" && !supported.has(character.codePointAt(0)!)) return character;
}

/**
 * Raderna att rita, efter kontroll att typsnittet kan skriva dem.
 *
 * Använd den för all text som ritas: ett inbäddat typsnitt ritar annars en tom
 * ruta för ett tecken det saknar, utan att säga ifrån.
 */
export function writableLines(value: string, font: TextFont) {
  const text = pdfText(value);
  const unsupported = firstUnsupported(font, text);
  if (unsupported !== undefined) throw new UnsupportedPdfCharacter(unsupported);
  return text.split("\n");
}

/** Klarar latinska, grekiska och kyrilliska bokstäver. */
export function embedUnicodeFont<Font, Fontkit>(pdf: TextDocument<Font, Fontkit>, fonts: UnicodeFonts<Fontkit>, weight: Weight = "regular") {
  pdf.registerFontkit(fonts.fontkit);
  return pdf.embedFont(fonts[weight], { subset: true });
}

/**
 * Typsnittet för ett dokument som innehåller `text`.
 *
 * Helvetica räcker för svenska men saknar bokstäver som Ł, ć och ş. En kund som
 * heter Łukasz eller Petrović gick därför inte att skriva avtal med. Valet avvisar
 * ingenting; det gör `writableLines` för det som faktiskt ritas.
 */
export async function embedFontFor<Font extends TextFont, Fontkit>(
  pdf: TextDocument<Font, Fontkit>, fonts: UnicodeFonts<Fontkit>, text: string, weight: Weight = "regular",
): Promise<Font> {
  const standard = await pdf.embedFont(weight === "bold" ? "Helvetica-Bold" : "Helvetica");
  return firstUnsupported(standard, pdfText(text)) === undefined ? standard : embedUnicodeFont(pdf, fonts, weight);
}

/** Radbryter vid ord. Ett ord som är bredare än raden delas i stället för att rinna ut över kanten. */
export function wrapPdfText(value: string, font: TextFont, size: number, width: number) {
  const fits = (line: string) => font.widthOfTextAtSize(line, size) <= width;
  const lines: string[] = [];
  for (const paragraph of writableLines(value, font)) {
    let line = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const candidate = line ? `${line} ${word}` : word;
      if (fits(candidate)) { line = candidate; continue; }
      if (line) lines.push(line);
      line = "";
      for (const character of word) {
        if (line && !fits(line + character)) { lines.push(line); line = ""; }
        line += character;
      }
    }
    lines.push(line);
  }
  return lines;
}
