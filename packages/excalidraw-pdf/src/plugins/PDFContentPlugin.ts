/**
 * PDFContentPlugin — ContentPlugin implementation for PDF rendering.
 *
 * Multi-page virtual scroll: a single ContentFrame element contains all pages
 * of a PDF. The plugin manages an internal scroll offset, renders only visible
 * pages (+ 1 buffer above/below), and uses an LRU page canvas cache.
 *
 * Supports text selection and copy in Content mode (double-click to enter).
 * Wheel events scroll through pages when in Content mode.
 */
import { loadPDFFromURL } from "../utils/pdfLoader";

import type { ExcalidrawContentFrameElement } from "@excaliread/element/types";
import type {
  ContentPlugin,
  ContentFramePointerEvent,
} from "@excaliread/excalidraw/pluginRegistry";
import type { StaticCanvasAppState } from "@excaliread/excalidraw/types";
import type { StaticCanvasRenderConfig } from "@excaliread/excalidraw/scene/types";

import type {
  PDFDocumentProxy,
} from "pdfjs-dist/types/src/display/api";

/** Text item stored per page */
interface PDFTextItem {
  text: string;
  bounds: { x: number; y: number; width: number; height: number };
  fontSize: number;
  fontFamily: string;
}

/** PDF-specific contentState schema — multi-page */
export interface PDFContentState {
  pdfDocumentId: string;
  totalPages: number;
  renderScale: number;
  /** Natural height of each page at scale=1 */
  pageHeights: number[];
  /** Assumed uniform width (widest page) */
  pageWidth: number;
  /** Internal Y scroll offset in element-local pixels */
  scrollOffset: number;
  /** Gap between pages in element-local pixels */
  pageGap: number;
  /** Text content per page (normalized 0-1 bounds within each page) */
  textContentByPage?: PDFTextItem[][];
}

// --- PDF Document Cache ---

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

const renderingInProgress = new Set<string>();

// --- Multi-page text selection state ---

interface PDFTextSelectionState {
  anchorPage: number;
  anchorItem: number;
  focusPage: number;
  focusItem: number;
  isSelecting: boolean;
}

const selectionStateMap = new Map<string, PDFTextSelectionState>();

// --- Render callback ---

let requestRender: ((elementId?: string) => void) | null = null;

export function setPdfRenderCallback(
  cb: (elementId?: string) => void,
): void {
  requestRender = cb;
}

// --- API base URL for fetching PDFs from backend ---

let pdfApiBaseUrl = "http://localhost:8000/api";

export function setPdfApiBaseUrl(url: string): void {
  pdfApiBaseUrl = url;
}

// --- Page geometry helpers ---

/**
 * Compute the Y offset of the top of each page in the virtual document,
 * accounting for gaps between pages. Scaled to element width.
 */
function computePageBoundaries(state: PDFContentState, elementWidth: number): number[] {
  const scale = elementWidth / state.pageWidth;
  const boundaries: number[] = [];
  let y = 0;
  for (let i = 0; i < state.totalPages; i++) {
    boundaries.push(y);
    y += state.pageHeights[i] * scale + state.pageGap;
  }
  return boundaries;
}

/**
 * Total virtual document height in element-local pixels.
 */
function computeTotalHeight(state: PDFContentState, elementWidth: number): number {
  const scale = elementWidth / state.pageWidth;
  let total = 0;
  for (let i = 0; i < state.totalPages; i++) {
    total += state.pageHeights[i] * scale;
    if (i < state.totalPages - 1) {
      total += state.pageGap;
    }
  }
  return total;
}

/**
 * Determine which pages are visible in the viewport given the current scroll offset.
 * Returns inclusive indices [firstPage, lastPage].
 */
function getVisiblePages(
  state: PDFContentState,
  elementWidth: number,
  elementHeight: number,
  buffer: number = 1,
): { firstPage: number; lastPage: number } {
  const boundaries = computePageBoundaries(state, elementWidth);
  const scale = elementWidth / state.pageWidth;
  const scrollTop = state.scrollOffset;
  const scrollBottom = scrollTop + elementHeight;

  let firstPage = 0;
  let lastPage = state.totalPages - 1;

  // Find first visible page
  for (let i = 0; i < state.totalPages; i++) {
    const pageBottom = boundaries[i] + state.pageHeights[i] * scale;
    if (pageBottom > scrollTop) {
      firstPage = i;
      break;
    }
  }

  // Find last visible page
  for (let i = firstPage; i < state.totalPages; i++) {
    lastPage = i;
    if (boundaries[i] >= scrollBottom) {
      break;
    }
  }

  // Add buffer pages
  firstPage = Math.max(0, firstPage - buffer);
  lastPage = Math.min(state.totalPages - 1, lastPage + buffer);

  return { firstPage, lastPage };
}

// --- Multi-page text selection helpers ---

/**
 * Find the text item at a point within a specific page.
 * nx, ny are normalized 0-1 within that page.
 */
function findTextItemOnPage(
  pageTextContent: PDFTextItem[] | undefined,
  nx: number,
  ny: number,
): number {
  if (!pageTextContent || pageTextContent.length === 0) {
    return -1;
  }

  // Exact hit
  for (let i = 0; i < pageTextContent.length; i++) {
    const { bounds } = pageTextContent[i];
    if (
      nx >= bounds.x &&
      nx <= bounds.x + bounds.width &&
      ny >= bounds.y &&
      ny <= bounds.y + bounds.height
    ) {
      return i;
    }
  }

  // Nearest within threshold
  const maxDist = 0.05;
  let bestIndex = -1;
  let bestDist = Infinity;
  for (let i = 0; i < pageTextContent.length; i++) {
    const { bounds } = pageTextContent[i];
    const cx = bounds.x + bounds.width / 2;
    const cy = bounds.y + bounds.height / 2;
    const dist = Math.sqrt((nx - cx) ** 2 + (ny - cy) ** 2);
    if (dist < maxDist && dist < bestDist) {
      bestDist = dist;
      bestIndex = i;
    }
  }

  return bestIndex;
}

/**
 * Given a local Y coordinate within the element, determine
 * which page and the normalized (0-1) position within that page.
 */
function resolveDocumentPosition(
  state: PDFContentState,
  localX: number,
  localY: number,
  elementWidth: number,
): { pageIndex: number; nx: number; ny: number } | null {
  const boundaries = computePageBoundaries(state, elementWidth);
  const scale = elementWidth / state.pageWidth;
  const docY = localY + state.scrollOffset;

  for (let i = state.totalPages - 1; i >= 0; i--) {
    const pageTop = boundaries[i];
    const scaledPageHeight = state.pageHeights[i] * scale;
    if (docY >= pageTop && docY < pageTop + scaledPageHeight) {
      const ny = (docY - pageTop) / scaledPageHeight;
      const nx = localX / elementWidth;
      return { pageIndex: i, nx, ny };
    }
  }

  return null;
}

/**
 * Extract selected text across pages.
 */
function extractMultiPageSelectedText(
  state: PDFContentState,
  sel: PDFTextSelectionState,
): string {
  if (!state.textContentByPage) {
    return "";
  }

  // Normalize direction so startPage <= endPage
  let startPage = sel.anchorPage;
  let startItem = sel.anchorItem;
  let endPage = sel.focusPage;
  let endItem = sel.focusItem;

  if (
    startPage > endPage ||
    (startPage === endPage && startItem > endItem)
  ) {
    [startPage, endPage] = [endPage, startPage];
    [startItem, endItem] = [endItem, startItem];
  }

  if (startPage < 0 || endPage < 0 || startItem < 0 || endItem < 0) {
    return "";
  }

  const parts: string[] = [];

  for (let page = startPage; page <= endPage; page++) {
    const pageText = state.textContentByPage[page];
    if (!pageText) {
      continue;
    }

    const fromItem = page === startPage ? startItem : 0;
    const toItem = page === endPage ? endItem : pageText.length - 1;

    for (let i = fromItem; i <= toItem; i++) {
      const item = pageText[i];
      if (!item) {
        continue;
      }

      if (parts.length > 0) {
        // Check for line break
        const prevItem = i > 0 ? pageText[i - 1] : null;
        if (prevItem) {
          const yGap = Math.abs(item.bounds.y - prevItem.bounds.y);
          const avgHeight = (item.bounds.height + prevItem.bounds.height) / 2;
          if (yGap > avgHeight * 0.5) {
            parts.push("\n");
          } else {
            parts.push(" ");
          }
        } else {
          // New page boundary
          parts.push("\n");
        }
      }

      parts.push(item.text);
    }
  }

  return parts.join("");
}

/**
 * Draw selection highlights for visible pages, adjusted for scroll offset.
 */
function drawMultiPageSelectionHighlights(
  element: ExcalidrawContentFrameElement,
  context: CanvasRenderingContext2D,
  state: PDFContentState,
  sel: PDFTextSelectionState,
): void {
  if (!state.textContentByPage) {
    return;
  }

  let startPage = sel.anchorPage;
  let startItem = sel.anchorItem;
  let endPage = sel.focusPage;
  let endItem = sel.focusItem;

  if (
    startPage > endPage ||
    (startPage === endPage && startItem > endItem)
  ) {
    [startPage, endPage] = [endPage, startPage];
    [startItem, endItem] = [endItem, startItem];
  }

  if (startPage < 0 || endPage < 0 || startItem < 0 || endItem < 0) {
    return;
  }

  const boundaries = computePageBoundaries(state, element.width);
  const scale = element.width / state.pageWidth;

  context.fillStyle = "rgba(59, 130, 246, 0.3)";

  for (let page = startPage; page <= endPage; page++) {
    const pageText = state.textContentByPage[page];
    if (!pageText) {
      continue;
    }

    const pageTop = boundaries[page] - state.scrollOffset;
    const scaledPageHeight = state.pageHeights[page] * scale;

    const fromItem = page === startPage ? startItem : 0;
    const toItem = page === endPage ? endItem : pageText.length - 1;

    for (let i = fromItem; i <= toItem; i++) {
      const item = pageText[i];
      if (!item) {
        continue;
      }

      const rx = item.bounds.x * element.width;
      const ry = pageTop + item.bounds.y * scaledPageHeight;
      const rw = item.bounds.width * element.width;
      const rh = item.bounds.height * scaledPageHeight;

      // Only draw if visible
      if (ry + rh > 0 && ry < element.height) {
        context.fillRect(rx, ry, rw, rh);
      }
    }
  }
}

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

    console.log(
      "[PDFContentPlugin:render] state:",
      "totalPages:", state.totalPages,
      "pageWidth:", state.pageWidth,
      "pageHeights:", state.pageHeights?.length,
      "scrollOffset:", state.scrollOffset,
      "elementSize:", element.width, "x", element.height,
      "hasTextByPage:", !!state.textContentByPage,
      "requestRenderSet:", !!requestRender,
    );

    const targetScale =
      (appState.zoom?.value ?? 1) * (state.renderScale || 2.0);

    // White background
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, element.width, element.height);

    const boundaries = computePageBoundaries(state, element.width);
    const scale = element.width / state.pageWidth;
    const { firstPage, lastPage } = getVisiblePages(
      state,
      element.width,
      element.height,
    );

    console.log(
      "[PDFContentPlugin:render] visible pages:",
      firstPage, "to", lastPage,
      "| boundaries[0..2]:", boundaries.slice(0, 3),
      "| scale:", scale,
      "| targetScale:", targetScale,
    );

    // Render each visible page
    for (let pageIdx = firstPage; pageIdx <= lastPage; pageIdx++) {
      const pageTop = boundaries[pageIdx] - state.scrollOffset;
      const scaledPageHeight = state.pageHeights[pageIdx] * scale;

      // Skip if entirely outside viewport
      if (pageTop + scaledPageHeight < 0 || pageTop > element.height) {
        continue;
      }

      const cached = pageCanvasCache.get(state.pdfDocumentId, pageIdx);

      console.log(
        "[PDFContentPlugin:render] page", pageIdx,
        "| pageTop:", pageTop.toFixed(1),
        "| scaledH:", scaledPageHeight.toFixed(1),
        "| cached:", !!cached,
      );

      if (cached) {
        const scaleDiff = Math.abs(cached.scale - targetScale);
        // Draw cached page canvas scaled to fit element width
        context.drawImage(
          cached.canvas as HTMLCanvasElement,
          0,
          pageTop,
          element.width,
          scaledPageHeight,
        );

        if (scaleDiff >= 0.3 && scaleDiff < 0.5) {
          // Re-render at better quality in background
          triggerAsyncRerender(element, state, pageIdx, targetScale);
        }
      } else {
        // Show loading placeholder for this page
        context.fillStyle = "#f5f5f5";
        context.fillRect(0, pageTop, element.width, scaledPageHeight);
        context.strokeStyle = "#e0e0e0";
        context.lineWidth = 1;
        context.strokeRect(0.5, pageTop + 0.5, element.width - 1, scaledPageHeight - 1);

        const fontSize = Math.min(14, element.width / 20);
        context.fillStyle = "#999999";
        context.font = `${fontSize}px sans-serif`;
        context.textAlign = "center";
        context.textBaseline = "middle";
        context.fillText(
          `Loading page ${pageIdx + 1}...`,
          element.width / 2,
          pageTop + scaledPageHeight / 2,
        );

        triggerAsyncRerender(element, state, pageIdx, targetScale);
      }

      // Draw gap between pages (light gray line)
      if (pageIdx < lastPage) {
        const gapY = pageTop + scaledPageHeight;
        context.fillStyle = "#e8e8e8";
        context.fillRect(0, gapY, element.width, state.pageGap);
      }
    }

    // Draw scrollbar indicator
    drawScrollbar(element, context, state);

    // Draw selection highlights
    const sel = selectionStateMap.get(element.id);
    if (sel && (sel.anchorItem >= 0 || sel.focusItem >= 0)) {
      drawMultiPageSelectionHighlights(element, context, state, sel);
    }
  },

  onWheel(element: ExcalidrawContentFrameElement, deltaY: number): boolean {
    const state = element.contentState as unknown as PDFContentState;
    const totalHeight = computeTotalHeight(state, element.width);
    const maxScroll = Math.max(0, totalHeight - element.height);
    const newOffset = Math.max(
      0,
      Math.min(maxScroll, state.scrollOffset + deltaY),
    );

    console.log(
      "[PDFContentPlugin:onWheel] deltaY:", deltaY,
      "| totalHeight:", totalHeight.toFixed(1),
      "| maxScroll:", maxScroll.toFixed(1),
      "| scrollOffset:", state.scrollOffset.toFixed(1), "→", newOffset.toFixed(1),
      "| requestRenderSet:", !!requestRender,
    );

    if (newOffset !== state.scrollOffset) {
      // Mutate directly — scrollOffset is ephemeral render state
      (element.contentState as unknown as PDFContentState).scrollOffset =
        newOffset;
      requestRender?.(element.id);
    }

    return true; // always consume wheel in content mode
  },

  onZoomChange(element: ExcalidrawContentFrameElement, zoom: number): void {
    // Zoom changes are handled through the cache in render()
  },

  async onMount(element: ExcalidrawContentFrameElement): Promise<void> {
    const state = element.contentState as unknown as PDFContentState;
    if (!state.pdfDocumentId) {
      return;
    }
    const targetScale = state.renderScale || 2.0;
    // Pre-render a limited number of pages to avoid overloading PDF.js.
    // The render() method will trigger on-demand loading for the rest.
    const MAX_PRERENDER = 5;
    const { firstPage, lastPage } = getVisiblePages(
      state,
      element.width,
      element.height,
    );
    const cappedLast = Math.min(lastPage, firstPage + MAX_PRERENDER - 1);
    console.log(
      "[PDFContentPlugin:onMount] pre-rendering pages",
      firstPage, "to", cappedLast,
      "| totalPages:", state.totalPages,
      "| visibleRange:", firstPage, "-", lastPage,
    );
    for (let i = firstPage; i <= cappedLast; i++) {
      triggerAsyncRerender(element, state, i, targetScale);
    }
  },

  onUnmount(element: ExcalidrawContentFrameElement): void {
    // No per-page cleanup needed; LRU cache handles eviction
  },

  onActivate(element: ExcalidrawContentFrameElement): void {
    // Content mode activated
  },

  onDeactivate(element: ExcalidrawContentFrameElement): void {
    selectionStateMap.delete(element.id);
    requestRender?.(element.id);
  },

  onPointerDown(
    element: ExcalidrawContentFrameElement,
    event: ContentFramePointerEvent,
  ): boolean {
    const state = element.contentState as unknown as PDFContentState;
    if (!state.textContentByPage) {
      console.log("[PDFContentPlugin:onPointerDown] no textContentByPage");
      return true;
    }

    const pos = resolveDocumentPosition(
      state,
      event.localX,
      event.localY,
      element.width,
    );

    console.log(
      "[PDFContentPlugin:onPointerDown]",
      "localX:", event.localX.toFixed(1),
      "localY:", event.localY.toFixed(1),
      "→ page:", pos?.pageIndex,
      "nx:", pos?.nx?.toFixed(3),
      "ny:", pos?.ny?.toFixed(3),
      "| scrollOffset:", state.scrollOffset,
      "| elementHeight:", element.height,
    );

    if (!pos) {
      selectionStateMap.set(element.id, {
        anchorPage: -1,
        anchorItem: -1,
        focusPage: -1,
        focusItem: -1,
        isSelecting: true,
      });
      return true;
    }

    const pageText = state.textContentByPage[pos.pageIndex];
    const itemIndex = findTextItemOnPage(pageText, pos.nx, pos.ny);

    console.log(
      "[PDFContentPlugin:onPointerDown] hit text item:",
      itemIndex,
      "| pageTextCount:", pageText?.length,
      "| text:", itemIndex >= 0 && pageText ? pageText[itemIndex]?.text : "(none)",
    );

    selectionStateMap.set(element.id, {
      anchorPage: pos.pageIndex,
      anchorItem: itemIndex,
      focusPage: pos.pageIndex,
      focusItem: itemIndex,
      isSelecting: true,
    });

    requestRender?.(element.id);
    return true;
  },

  onPointerMove(
    element: ExcalidrawContentFrameElement,
    event: ContentFramePointerEvent,
  ): boolean {
    const sel = selectionStateMap.get(element.id);
    if (!sel || !sel.isSelecting) {
      return true;
    }

    const state = element.contentState as unknown as PDFContentState;
    if (!state.textContentByPage) {
      return true;
    }

    const pos = resolveDocumentPosition(
      state,
      event.localX,
      event.localY,
      element.width,
    );

    if (!pos) {
      return true;
    }

    const pageText = state.textContentByPage[pos.pageIndex];
    const itemIndex = findTextItemOnPage(pageText, pos.nx, pos.ny);

    if (
      itemIndex >= 0 &&
      (pos.pageIndex !== sel.focusPage || itemIndex !== sel.focusItem)
    ) {
      sel.focusPage = pos.pageIndex;
      sel.focusItem = itemIndex;
      requestRender?.(element.id);
    }

    return true;
  },

  onPointerUp(
    element: ExcalidrawContentFrameElement,
    event: ContentFramePointerEvent,
  ): boolean {
    const sel = selectionStateMap.get(element.id);
    if (sel) {
      sel.isSelecting = false;
    }
    return true;
  },

  onCopy(element: ExcalidrawContentFrameElement): string | null {
    const sel = selectionStateMap.get(element.id);
    if (!sel || (sel.anchorItem < 0 && sel.focusItem < 0)) {
      return null;
    }

    const state = element.contentState as unknown as PDFContentState;
    const text = extractMultiPageSelectedText(state, sel);
    return text || null;
  },

  validateContentState(state: Record<string, unknown>): boolean {
    return (
      typeof state.pdfDocumentId === "string" &&
      typeof state.totalPages === "number" &&
      (state.totalPages as number) > 0 &&
      Array.isArray(state.pageHeights) &&
      (state.pageHeights as unknown[]).length === (state.totalPages as number)
    );
  },
};

// --- Helper functions ---

function drawScrollbar(
  element: ExcalidrawContentFrameElement,
  context: CanvasRenderingContext2D,
  state: PDFContentState,
): void {
  const totalHeight = computeTotalHeight(state, element.width);
  if (totalHeight <= element.height) {
    return; // no scrollbar needed if content fits
  }

  const scrollbarWidth = 4;
  const scrollbarX = element.width - scrollbarWidth - 2;
  const viewportRatio = element.height / totalHeight;
  const scrollbarHeight = Math.max(20, element.height * viewportRatio);
  const scrollRange = element.height - scrollbarHeight;
  const maxScroll = totalHeight - element.height;
  const scrollbarY =
    maxScroll > 0 ? (state.scrollOffset / maxScroll) * scrollRange : 0;

  // Track
  context.fillStyle = "rgba(0, 0, 0, 0.05)";
  context.fillRect(scrollbarX, 0, scrollbarWidth, element.height);

  // Thumb
  context.fillStyle = "rgba(0, 0, 0, 0.25)";
  context.fillRect(scrollbarX, scrollbarY, scrollbarWidth, scrollbarHeight);
}

function renderLoadingPlaceholder(
  element: ExcalidrawContentFrameElement,
  context: CanvasRenderingContext2D,
  message: string,
): void {
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, element.width, element.height);

  context.strokeStyle = "#e0e0e0";
  context.lineWidth = 1;
  context.strokeRect(0.5, 0.5, element.width - 1, element.height - 1);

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
  pageIndex: number,
  targetScale: number,
): Promise<void> {
  const renderKey = `${element.id}:${pageIndex}:${targetScale}`;
  if (renderingInProgress.has(renderKey)) {
    return;
  }
  renderingInProgress.add(renderKey);

  console.log(
    "[PDFContentPlugin:triggerAsyncRerender] START",
    "| elementId:", element.id,
    "| pageIndex:", pageIndex,
    "| targetScale:", targetScale,
    "| docId:", state.pdfDocumentId,
  );

  try {
    const wasCached = pdfDocumentCache.has(state.pdfDocumentId);
    const pdfDoc = await pdfDocumentCache.get(
      state.pdfDocumentId,
      async () => {
        const downloadUrl = `${pdfApiBaseUrl}/pdf/${state.pdfDocumentId}/download`;
        return loadPDFFromURL(downloadUrl);
      },
    );
    if (!pdfDoc) {
      return;
    }

    const page = await pdfDoc.getPage(pageIndex + 1); // PDF.js uses 1-based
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
      pageIndex,
      canvas,
      targetScale,
    );

    console.log(
      "[PDFContentPlugin:triggerAsyncRerender] DONE — cached page", pageIndex,
      "| canvasSize:", canvas.width, "x", canvas.height,
    );

    requestRender?.(element.id);
  } finally {
    renderingInProgress.delete(renderKey);
  }
}
