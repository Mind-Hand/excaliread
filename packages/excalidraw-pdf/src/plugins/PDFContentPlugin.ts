/**
 * PDFContentPlugin — ContentPlugin implementation for PDF rendering.
 *
 * Uses PDF.js to render PDF pages directly to canvas with a three-level
 * cache system for optimal performance during zoom/scroll.
 */
import * as pdfjs from "pdfjs-dist";

import type { ExcalidrawContentFrameElement } from "@excaliread/element/types";
import type {
  ContentPlugin,
  ContentFramePointerEvent,
} from "@excaliread/excalidraw/pluginRegistry";
import type { StaticCanvasAppState } from "@excaliread/excalidraw/types";
import type { StaticCanvasRenderConfig } from "@excaliread/excalidraw/scene/types";

import type {
  PDFDocumentProxy,
  PDFPageProxy,
} from "pdfjs-dist/types/src/display/api";

/** PDF-specific contentState schema */
export interface PDFContentState {
  pdfDocumentId: string;
  pageIndex: number;
  renderScale: number;
  textContent?: Array<{
    text: string;
    bounds: { x: number; y: number; width: number; height: number };
    fontSize: number;
    fontFamily: string;
  }>;
  viewportOffset?: { x: number; y: number };
}

// --- PDF Document Cache ---

/**
 * Global cache sharing PDFDocumentProxy across pages from the same document.
 */
class PDFDocumentCache {
  private cache = new Map<
    string,
    { document: PDFDocumentProxy; refCount: number }
  >();

  async get(
    documentId: string,
    loader?: () => Promise<PDFDocumentProxy>,
  ): Promise<PDFDocumentProxy | undefined> {
    const entry = this.cache.get(documentId);
    if (entry) {
      entry.refCount++;
      return entry.document;
    }
    if (loader) {
      const document = await loader();
      this.cache.set(documentId, { document, refCount: 1 });
      return document;
    }
    return undefined;
  }

  release(documentId: string): void {
    const entry = this.cache.get(documentId);
    if (entry) {
      entry.refCount--;
      if (entry.refCount <= 0) {
        entry.document.destroy();
        this.cache.delete(documentId);
      }
    }
  }

  has(documentId: string): boolean {
    return this.cache.has(documentId);
  }
}

export const pdfDocumentCache = new PDFDocumentCache();

// --- Page Canvas Cache (LRU, max 20) ---

interface CachedPageCanvas {
  canvas: HTMLCanvasElement | OffscreenCanvas;
  scale: number;
  pageIndex: number;
  documentId: string;
}

class PageCanvasLRUCache {
  private cache = new Map<string, CachedPageCanvas>();
  private readonly maxSize: number;

  constructor(maxSize: number = 20) {
    this.maxSize = maxSize;
  }

  private makeKey(documentId: string, pageIndex: number): string {
    return `${documentId}:${pageIndex}`;
  }

  get(documentId: string, pageIndex: number): CachedPageCanvas | undefined {
    const key = this.makeKey(documentId, pageIndex);
    const entry = this.cache.get(key);
    if (entry) {
      // Move to end (most recently used)
      this.cache.delete(key);
      this.cache.set(key, entry);
    }
    return entry;
  }

  set(
    documentId: string,
    pageIndex: number,
    canvas: HTMLCanvasElement | OffscreenCanvas,
    scale: number,
  ): void {
    const key = this.makeKey(documentId, pageIndex);
    if (this.cache.has(key)) {
      this.cache.delete(key);
    }

    // Evict LRU if at capacity
    while (this.cache.size >= this.maxSize) {
      const firstKey = this.cache.keys().next().value;
      if (firstKey !== undefined) {
        this.cache.delete(firstKey);
      }
    }

    this.cache.set(key, { canvas, scale, pageIndex, documentId });
  }

  delete(documentId: string, pageIndex: number): boolean {
    return this.cache.delete(this.makeKey(documentId, pageIndex));
  }

  clear(): void {
    this.cache.clear();
  }
}

const pageCanvasCache = new PageCanvasLRUCache(20);

// --- Render state tracking ---

/** Set of element IDs currently being rendered (to avoid duplicate render calls) */
const renderingInProgress = new Set<string>();

// --- PDFContentPlugin ---

export const PDFContentPlugin: ContentPlugin = {
  type: "pdf",

  render(
    element: ExcalidrawContentFrameElement,
    context: CanvasRenderingContext2D,
    appState: StaticCanvasAppState,
    renderConfig: StaticCanvasRenderConfig,
  ): void {
    const state = element.contentState as unknown as PDFContentState;
    if (!state.pdfDocumentId) {
      renderLoadingPlaceholder(element, context, "No PDF document");
      return;
    }

    const targetScale =
      (appState.zoom?.value ?? 1) * (state.renderScale || 2.0);
    const cached = pageCanvasCache.get(state.pdfDocumentId, state.pageIndex);

    if (cached) {
      const scaleDiff = Math.abs(cached.scale - targetScale);

      if (scaleDiff < 0.3) {
        // L1 hit: direct drawImage, zero latency
        drawCachedCanvas(element, context, cached.canvas);
        return;
      }

      if (scaleDiff < 0.5) {
        // L2 approximate: draw old cache, async re-render
        drawCachedCanvas(element, context, cached.canvas);
        triggerAsyncRerender(element, state, targetScale);
        return;
      }
    }

    // L3 miss: show loading placeholder, async render
    renderLoadingPlaceholder(
      element,
      context,
      `Loading page ${state.pageIndex + 1}...`,
    );
    triggerAsyncRerender(element, state, targetScale);
  },

  onZoomChange(element: ExcalidrawContentFrameElement, zoom: number): void {
    // Zoom changes are handled automatically through the three-level cache
    // in the render method. No additional action needed here.
  },

  async onMount(element: ExcalidrawContentFrameElement): Promise<void> {
    const state = element.contentState as unknown as PDFContentState;
    if (!state.pdfDocumentId) {
      return;
    }

    // Pre-render the page at default scale
    const targetScale = state.renderScale || 2.0;
    triggerAsyncRerender(element, state, targetScale);
  },

  onUnmount(element: ExcalidrawContentFrameElement): void {
    const state = element.contentState as unknown as PDFContentState;
    if (state.pdfDocumentId) {
      pageCanvasCache.delete(state.pdfDocumentId, state.pageIndex);
    }
  },

  onActivate(element: ExcalidrawContentFrameElement): void {
    // Content mode activated — could enable text selection cursor
  },

  onDeactivate(element: ExcalidrawContentFrameElement): void {
    // Content mode deactivated
  },

  onPointerDown(
    element: ExcalidrawContentFrameElement,
    event: ContentFramePointerEvent,
  ): boolean {
    // Future: text selection start
    return false;
  },

  onPointerMove(
    element: ExcalidrawContentFrameElement,
    event: ContentFramePointerEvent,
  ): boolean {
    // Future: text selection drag
    return false;
  },

  onPointerUp(
    element: ExcalidrawContentFrameElement,
    event: ContentFramePointerEvent,
  ): boolean {
    // Future: text selection end
    return false;
  },

  validateContentState(state: Record<string, unknown>): boolean {
    return (
      typeof state.pdfDocumentId === "string" &&
      typeof state.pageIndex === "number" &&
      state.pageIndex >= 0
    );
  },
};

// --- Helper functions ---

function drawCachedCanvas(
  element: ExcalidrawContentFrameElement,
  context: CanvasRenderingContext2D,
  cachedCanvas: HTMLCanvasElement | OffscreenCanvas,
): void {
  context.drawImage(
    cachedCanvas as HTMLCanvasElement,
    0,
    0,
    element.width,
    element.height,
  );
}

function renderLoadingPlaceholder(
  element: ExcalidrawContentFrameElement,
  context: CanvasRenderingContext2D,
  message: string,
): void {
  // White background
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, element.width, element.height);

  // Light border
  context.strokeStyle = "#e0e0e0";
  context.lineWidth = 1;
  context.strokeRect(0.5, 0.5, element.width - 1, element.height - 1);

  // Loading text
  const fontSize = Math.min(14, element.width / 15, element.height / 10);
  context.fillStyle = "#999999";
  context.font = `${fontSize}px sans-serif`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(message, element.width / 2, element.height / 2);
}

async function triggerAsyncRerender(
  element: ExcalidrawContentFrameElement,
  state: PDFContentState,
  targetScale: number,
): Promise<void> {
  const renderKey = `${element.id}:${state.pageIndex}:${targetScale}`;
  if (renderingInProgress.has(renderKey)) {
    return;
  }
  renderingInProgress.add(renderKey);

  try {
    const pdfDoc = await pdfDocumentCache.get(state.pdfDocumentId);
    if (!pdfDoc) {
      return;
    }

    const page = await pdfDoc.getPage(state.pageIndex + 1); // PDF.js uses 1-based indexing
    const viewport = page.getViewport({ scale: targetScale });

    const canvas = document.createElement("canvas");
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return;
    }

    await page.render({
      canvasContext: ctx,
      viewport,
    }).promise;

    pageCanvasCache.set(
      state.pdfDocumentId,
      state.pageIndex,
      canvas,
      targetScale,
    );
  } finally {
    renderingInProgress.delete(renderKey);
  }
}
