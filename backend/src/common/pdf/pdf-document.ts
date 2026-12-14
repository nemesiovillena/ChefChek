import * as path from "path";
import PDFDocument from "pdfkit";

/**
 * Tipografía de los PDF: Geist, la misma de la app (docs/design.md), embebida
 * desde fonts/ (licencia OFL). nest-cli.json copia fonts/ a dist con la misma
 * ruta, así que __dirname sirve en dev, en tests y en producción.
 */
export const PDF_FONT = {
  regular: "Geist",
  bold: "Geist-Bold",
  italic: "Geist-Italic",
} as const;

const FONT_FILES: Record<(typeof PDF_FONT)[keyof typeof PDF_FONT], string> = {
  [PDF_FONT.regular]: "Geist-Regular.ttf",
  [PDF_FONT.bold]: "Geist-Bold.ttf",
  [PDF_FONT.italic]: "Geist-Italic.ttf",
};

/** Documento PDF con Geist registrada y puesta como fuente por defecto. */
export function createPdfDocument(
  options?: PDFKit.PDFDocumentOptions,
): PDFKit.PDFDocument {
  const doc = new PDFDocument(options);
  for (const [name, file] of Object.entries(FONT_FILES)) {
    doc.registerFont(name, path.join(__dirname, "fonts", file));
  }
  return doc.font(PDF_FONT.regular);
}
