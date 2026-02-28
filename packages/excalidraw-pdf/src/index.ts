/**
 * @excaliread/excalidraw-pdf
 * PDF reading and annotation capabilities for Excalidraw
 */

// Types
export type {
  PDFPageImageElement,
  AnnotationCardElement,
  PDFTextItem,
  Rectangle,
  AIMetadata,
  AnnotationSourceLink,
} from "./types/elements";

export {
  isPDFPageElement,
  isAnnotationCardElement,
  getPDFPageData,
  getAnnotationCardData,
} from "./types/elements";

// PDF utilities
export {
  loadPDFDocument,
  loadPDFFromURL,
  renderPageToCanvas,
  canvasToBlob,
  blobToDataURL,
  extractTextContent,
  getPDFMetadata,
} from "./utils/pdfLoader";

// Coordinate utilities
export {
  screenToCanvas,
  canvasToElementLocal,
  screenToElementLocal,
  denormalizeBounds,
  normalizeBounds,
  pointInRect,
  calculateBoundingBox,
  elementLocalToCanvas,
} from "./utils/coordinateMapper";

// ContentFrame plugin (Frame Plugin Architecture)
export { PDFContentPlugin, pdfDocumentCache, setPdfRenderCallback } from "./plugins/PDFContentPlugin";
export type { PDFContentState } from "./plugins/PDFContentPlugin";
