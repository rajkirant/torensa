// Extract text from a PDF entirely in the browser.
//
// Pages with a text layer are read with pdf.js. Pages without one (scans,
// photos of documents) are rendered to a canvas and read with Tesseract
// OCR (tesseract.js). The PDF never leaves the device: only the OCR engine
// and its language data are downloaded, once, the first time a scanned
// page needs them.

import type { Worker as OcrWorker } from "tesseract.js";

export type ExtractStage = "reading" | "loading-ocr" | "ocr";

export interface ExtractProgress {
  stage: ExtractStage;
  page: number;
  pages: number;
}

export interface ExtractResult {
  text: string;
  pages: number;
  ocrPages: number;
}

// A page whose text layer has fewer characters than this is treated as a
// scan, so a scanned page with only a stamped page number still gets OCR.
const MIN_TEXT_LAYER_CHARS = 20;

// Render scanned pages at about 216 DPI (3 x 72), capped so that a large
// page doesn't produce an oversized canvas.
const OCR_SCALE = 3;
const OCR_MAX_SIDE_PX = 3200;

// Tesseract language codes per site language. English is always included,
// since documents often mix it in.
const OCR_LANGUAGES: Record<string, string[]> = {
  en: ["eng"],
  de: ["deu", "eng"],
  nl: ["nld", "eng"],
  es: ["spa", "eng"],
  ru: ["rus", "eng"],
};

export function ocrLanguagesFor(siteLanguage: string): string[] {
  return OCR_LANGUAGES[siteLanguage] ?? OCR_LANGUAGES.en;
}

export class PdfPasswordError extends Error {
  constructor() {
    super("This PDF is password-protected. Unlock it first, then try again.");
    this.name = "PdfPasswordError";
  }
}

type TextContentItem = { str?: string; hasEOL?: boolean };

function textFromItems(items: TextContentItem[]): string {
  let out = "";
  for (const item of items) {
    if (typeof item.str !== "string") continue;
    out += item.str;
    if (item.hasEOL) out += "\n";
  }
  return out;
}

export async function extractPdfText(
  file: File,
  siteLanguage: string,
  onProgress?: (progress: ExtractProgress) => void,
): Promise<ExtractResult> {
  const pdfjs = await import("pdfjs-dist");
  const { default: workerUrl } = await import(
    "pdfjs-dist/build/pdf.worker.min.mjs?url"
  );
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

  const data = new Uint8Array(await file.arrayBuffer());
  let pdf;
  try {
    pdf = await pdfjs.getDocument({ data }).promise;
  } catch (err) {
    if (err instanceof Error && err.name === "PasswordException") {
      throw new PdfPasswordError();
    }
    throw err;
  }

  const pages = pdf.numPages;
  const pageTexts: string[] = [];
  let ocrPages = 0;
  let ocr: OcrWorker | null = null;

  try {
    for (let n = 1; n <= pages; n++) {
      onProgress?.({ stage: "reading", page: n, pages });
      const page = await pdf.getPage(n);
      const content = await page.getTextContent();
      let text = textFromItems(content.items as TextContentItem[]);

      if (text.replace(/\s/g, "").length < MIN_TEXT_LAYER_CHARS) {
        if (!ocr) {
          onProgress?.({ stage: "loading-ocr", page: n, pages });
          const { createWorker } = await import("tesseract.js");
          ocr = await createWorker(ocrLanguagesFor(siteLanguage));
        }
        onProgress?.({ stage: "ocr", page: n, pages });

        const base = page.getViewport({ scale: 1 });
        const scale = Math.min(
          OCR_SCALE,
          OCR_MAX_SIDE_PX / Math.max(base.width, base.height),
        );
        const viewport = page.getViewport({ scale });
        const canvas = document.createElement("canvas");
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Your browser could not prepare the page for OCR.");
        // White background: transparent areas otherwise read as black.
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport, canvas }).promise;

        const result = await ocr.recognize(canvas);
        const ocrText = result.data.text ?? "";
        if (ocrText.replace(/\s/g, "").length > text.replace(/\s/g, "").length) {
          text = ocrText;
        }
        ocrPages++;
        canvas.width = 0;
        canvas.height = 0;
      }

      pageTexts.push(text.trim());
      page.cleanup();
    }
  } finally {
    if (ocr) await ocr.terminate();
    await pdf.destroy();
  }

  return {
    text: pageTexts.filter((t) => t.length > 0).join("\n\n"),
    pages,
    ocrPages,
  };
}
