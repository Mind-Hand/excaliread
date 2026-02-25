/**
 * Excaliread PDF element type definitions
 * Extends Excalidraw elements with PDF-specific metadata
 */

import type {
  ExcalidrawImageElement,
  ExcalidrawTextElement,
  ExcalidrawElement,
} from "@excalidraw/excalidraw/types";

/**
 * Rectangle type for bounds
 */
export interface Rectangle {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Text item extracted from PDF with normalized coordinates
 */
export interface PDFTextItem {
  text: string;
  /** Normalized coordinates (0-1) relative to element's top-left */
  bounds: Rectangle;
  fontSize: number;
  fontFamily: string;
}

/**
 * PDF page rendered as an Excalidraw ImageElement
 * Text content is stored in customData for selection
 */
export type PDFPageImageElement = ExcalidrawImageElement & {
  customData?: {
    excaliread?: {
      type: "pdf-page";
      pdfDocumentId: string;
      pageIndex: number;
      originalDimensions: {
        width: number;
        height: number;
      };
      textContent: {
        items: PDFTextItem[];
      };
      /** DPI scale used when rendering (e.g., 2.0 for 2x) */
      renderScale: number;
    };
  };
};

/**
 * AI metadata for annotation cards
 */
export interface AIMetadata {
  operation: "summarize" | "translate" | "qa";
  /** Original text before AI processing */
  originalText?: string;
  /** User's question (for Q&A) */
  prompt?: string;
  /** AI model used */
  model: string;
  /** Timestamp of AI operation */
  timestamp: number;
}

/**
 * Link from annotation card to source PDF text
 */
export interface AnnotationSourceLink {
  /** ID of the PDFPageImageElement */
  pageElementId: string;
  textSelection: {
    /** Index into textContent.items array */
    startItemIndex: number;
    endItemIndex: number;
    selectedText: string;
  };
}

/**
 * Annotation card created from selected PDF text
 * Extended TextElement with link to source
 */
export type AnnotationCardElement = ExcalidrawTextElement & {
  customData?: {
    excaliread?: {
      type: "annotation-card";
      linkedTo: AnnotationSourceLink;
      aiMetadata?: AIMetadata;
    };
  };
};

/**
 * Type guard to check if element is a PDF page
 */
export function isPDFPageElement(
  element: ExcalidrawElement | null | undefined,
): element is PDFPageImageElement {
  return (
    element !== null &&
    element !== undefined &&
    element.type === "image" &&
    element.customData?.excaliread?.type === "pdf-page"
  );
}

/**
 * Type guard to check if element is an annotation card
 */
export function isAnnotationCardElement(
  element: ExcalidrawElement | null | undefined,
): element is AnnotationCardElement {
  return (
    element !== null &&
    element !== undefined &&
    element.type === "text" &&
    element.customData?.excaliread?.type === "annotation-card"
  );
}

/**
 * Get PDF-specific custom data from element
 */
export function getPDFPageData(element: PDFPageImageElement) {
  return element.customData?.excaliread;
}

/**
 * Get annotation card custom data from element
 */
export function getAnnotationCardData(element: AnnotationCardElement) {
  return element.customData?.excaliread;
}
