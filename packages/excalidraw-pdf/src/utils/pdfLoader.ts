/**
 * PDF.js integration utilities
 */

import * as pdfjs from "pdfjs-dist";
// @ts-ignore — Vite-specific import suffix
import pdfjsWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

import type {
  PDFDocumentProxy,
  PDFPageProxy,
} from "pdfjs-dist/types/src/display/api";
import type { PageViewport } from "pdfjs-dist/types/src/display/display_utils";
import type { PDFTextItem, Rectangle } from "../types/elements";

if (typeof window !== "undefined") {
  pdfjs.GlobalWorkerOptions.workerSrc = pdfjsWorkerUrl;
}

/**
 * Load a PDF document from a File object
 */
export async function loadPDFDocument(file: File): Promise<PDFDocumentProxy> {
  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjs.getDocument({ data: arrayBuffer });
  return await loadingTask.promise;
}

/**
 * Load a PDF document from a URL
 */
export async function loadPDFFromURL(url: string): Promise<PDFDocumentProxy> {
  const loadingTask = pdfjs.getDocument(url);
  return await loadingTask.promise;
}

/**
 * Render a PDF page to a canvas
 * @param page PDF page proxy
 * @param scale DPI scale (e.g., 2.0 for retina)
 * @returns Canvas element with rendered page
 */
export async function renderPageToCanvas(
  page: PDFPageProxy,
  scale: number = 2.0,
): Promise<HTMLCanvasElement> {
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");

  if (!context) {
    throw new Error("Failed to get canvas 2D context");
  }

  canvas.width = viewport.width;
  canvas.height = viewport.height;

  const renderContext = {
    canvasContext: context,
    viewport,
  };

  await page.render(renderContext).promise;

  return canvas;
}

/**
 * Convert canvas to blob
 */
export async function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string = "image/png",
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error("Failed to convert canvas to blob"));
      }
    }, mimeType);
  });
}

/**
 * Convert blob to data URL
 */
export async function blobToDataURL(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

/**
 * Extract text content from a PDF page with normalized coordinates
 */
export async function extractTextContent(
  page: PDFPageProxy,
  viewport: PageViewport,
): Promise<PDFTextItem[]> {
  const textContent = await page.getTextContent();

  const items: PDFTextItem[] = [];

  for (const item of textContent.items) {
    // Type guard for TextItem (has 'str' property)
    if ("str" in item && item.str.trim()) {
      // Strip null characters (\u0000) — PostgreSQL cannot store them in text/JSON
      item.str = item.str.replace(/\u0000/g, "");
      const transform = item.transform;
      // PDF.js transform: [scaleX, skewY, skewX, scaleY, x, y]
      const [scaleX, , , scaleY, x, y] = transform;

      // Normalize coordinates to 0-1 range
      const normalizedBounds: Rectangle = {
        x: x / viewport.width,
        // PDF coordinates are bottom-up, flip to top-down
        y: 1 - (y + item.height) / viewport.height,
        width: item.width / viewport.width,
        height: item.height / viewport.height,
      };

      items.push({
        text: item.str,
        bounds: normalizedBounds,
        fontSize: item.height,
        fontFamily: item.fontName || "sans-serif",
      });
    }
  }

  return items;
}

/**
 * Get PDF metadata
 */
export async function getPDFMetadata(pdf: PDFDocumentProxy) {
  const metadata = await pdf.getMetadata();
  return {
    numPages: pdf.numPages,
    info: metadata.info,
    metadata: metadata.metadata,
  };
}
