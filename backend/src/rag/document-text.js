import { createHash } from "node:crypto";
import { HttpError, requireThat } from "../infrastructure/errors.js";

export function chunksFor(pages) {
  const chunks = [];
  for (const page of pages) {
    const text = page.text.replace(/\r\n?/g, "\n").replace(/\0/g, "").trim();
    for (let start = 0; start < text.length;) {
      let end = Math.min(start + 1400, text.length);
      if (end < text.length) {
        const stop = text.lastIndexOf(" ", end);
        if (stop > start + 900) end = stop;
      }
      const content = text.slice(start, end).trim();
      if (content) chunks.push({ page: page.page, text: content });
      if (end === text.length) break;
      start = Math.max(start + 1, end - 160);
    }
  }
  return chunks;
}
export async function extractDocumentText(input) {
  const extension = input.name.split(".").at(-1).toLowerCase();
  requireThat(
    ["pdf", "txt", "csv", "md"].includes(extension),
    422,
    "Upload PDF, TXT, CSV or Markdown.",
  );
  requireThat(!/[\\/\x00-\x1f]/.test(input.name), 422, "Use a plain filename.");
  let pages;
  if (extension === "pdf") {
    requireThat(
      input.encoding === "base64" &&
        /^[A-Za-z0-9+/\r\n]*={0,2}$/.test(input.content),
      422,
      "Upload the PDF as base64.",
    );
    const buffer = Buffer.from(input.content, "base64");
    requireThat(
      buffer.length <= 2 * 1024 * 1024 &&
        buffer.subarray(0, 5).toString() === "%PDF-",
      422,
      "Use a PDF up to 2 MiB.",
    );
    let pdf, loading;
    try {
      const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
      loading = getDocument({
        data: new Uint8Array(buffer),
        isEvalSupported: false,
        useSystemFonts: true,
        disableFontFace: true,
      });
      pdf = await loading.promise;
      requireThat(pdf.numPages <= 150, 422, "Use a PDF with up to 150 pages.");
      pages = [];
      for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i),
          content = await page.getTextContent();
        pages.push({
          page: i,
          text: content.items
            .map((item) => (item.str || "") + (item.hasEOL ? "\n" : " "))
            .join(""),
        });
      }
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(
        422,
        "PDF text could not be extracted. Use an unlocked text PDF or paste extracted text.",
      );
    } finally {
      await loading?.destroy();
    }
  } else {
    requireThat(
      input.encoding === "utf8",
      422,
      "Text documents must use UTF-8.",
    );
    pages = [{ page: null, text: input.content }];
  }
  const text = pages
    .map((p) => p.text)
    .join("\n")
    .trim();
  requireThat(
    text.length >= 20 && text.length <= 200000,
    422,
    "Use 20–200,000 extracted text characters. Scanned PDFs need OCR before upload.",
  );
  const hash = createHash("sha256").update(text).digest("hex");
  return { extension, pages, text, hash };
}
