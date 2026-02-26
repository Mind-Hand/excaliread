import { isContentFrameElement } from "@excaliread/element";

import type {
  ExcalidrawContentFrameElement,
  ExcalidrawElement,
} from "@excaliread/element/types";

import { pluginRegistry } from "./pluginRegistry";

import type { AppState } from "./types";

/**
 * Visibility group for a ContentFrame element.
 */
export type VisibilityGroup = "visible" | "preload" | "offscreen";

/**
 * Classification result for a single ContentFrame element.
 */
export type ContentFrameClassification = {
  element: ExcalidrawContentFrameElement;
  group: VisibilityGroup;
};

/**
 * ContentFrameVisibility determines which ContentFrame elements are
 * visible, preloadable, or offscreen based on the current viewport.
 *
 * This drives lifecycle management: visible/preload elements get onMount(),
 * offscreen elements get onUnmount() to free resources.
 */
export class ContentFrameVisibility {
  /** Margin in scene units around the viewport for preloading */
  private static readonly PRELOAD_MARGIN = 500;

  /**
   * Classify all ContentFrame elements into visibility groups.
   */
  static classify(
    elements: readonly ExcalidrawElement[],
    appState: AppState,
  ): ContentFrameClassification[] {
    const results: ContentFrameClassification[] = [];

    // Compute viewport bounds in scene coordinates
    const viewportLeft = -appState.scrollX;
    const viewportTop = -appState.scrollY;
    const viewportRight = viewportLeft + appState.width / appState.zoom.value;
    const viewportBottom = viewportTop + appState.height / appState.zoom.value;

    for (const element of elements) {
      if (!isContentFrameElement(element) || element.isDeleted) {
        continue;
      }

      const elRight = element.x + element.width;
      const elBottom = element.y + element.height;

      // Check if element intersects viewport
      const isVisible =
        element.x < viewportRight &&
        elRight > viewportLeft &&
        element.y < viewportBottom &&
        elBottom > viewportTop;

      if (isVisible) {
        results.push({ element, group: "visible" });
        continue;
      }

      // Check if element is within preload margin
      const margin = ContentFrameVisibility.PRELOAD_MARGIN;
      const isPreload =
        element.x < viewportRight + margin &&
        elRight > viewportLeft - margin &&
        element.y < viewportBottom + margin &&
        elBottom > viewportTop - margin;

      if (isPreload) {
        results.push({ element, group: "preload" });
        continue;
      }

      results.push({ element, group: "offscreen" });
    }

    return results;
  }

  /**
   * Manage lifecycle of ContentFrame elements based on visibility.
   * Calls onMount for newly visible elements and onUnmount for
   * elements that have gone offscreen.
   */
  static updateLifecycle(
    classifications: ContentFrameClassification[],
    mountedIds: Set<string>,
  ): Set<string> {
    const newMountedIds = new Set<string>();

    for (const { element, group } of classifications) {
      const shouldBeMounted = group === "visible" || group === "preload";
      const isMounted = mountedIds.has(element.id);

      if (shouldBeMounted && !isMounted) {
        // Mount
        const plugin = pluginRegistry.get(element.contentType);
        console.log("[ContentFrameVisibility] Mounting element:", element.id,
          "contentType:", element.contentType, "pluginFound:", !!plugin);
        plugin?.onMount?.(element);
        newMountedIds.add(element.id);
      } else if (shouldBeMounted && isMounted) {
        // Already mounted, keep it
        newMountedIds.add(element.id);
      } else if (!shouldBeMounted && isMounted) {
        // Unmount
        const plugin = pluginRegistry.get(element.contentType);
        plugin?.onUnmount?.(element);
        // Don't add to newMountedIds
      }
      // If !shouldBeMounted && !isMounted: nothing to do
    }

    return newMountedIds;
  }
}

/**
 * RenderThrottle debounces re-render requests during rapid scroll/zoom
 * to avoid excessive plugin render calls (e.g., PDF.js rendering).
 */
export class RenderThrottle {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly delay: number;

  constructor(delayMs: number = 150) {
    this.delay = delayMs;
  }

  /**
   * Request a render. The callback will be called after the debounce
   * period has elapsed without any new requests.
   */
  request(callback: () => void): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      callback();
    }, this.delay);
  }

  /**
   * Cancel any pending render request.
   */
  cancel(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  /**
   * Check if a render request is pending.
   */
  isPending(): boolean {
    return this.timer !== null;
  }
}

/**
 * LRU cache for rendered content frame canvases.
 * Evicts least recently used entries when the max size is exceeded.
 */
export class ContentFrameCanvasCache {
  private cache = new Map<
    string,
    { canvas: HTMLCanvasElement | OffscreenCanvas; scale: number }
  >();
  private readonly maxSize: number;

  constructor(maxSize: number = 20) {
    this.maxSize = maxSize;
  }

  get(
    elementId: string,
  ):
    | { canvas: HTMLCanvasElement | OffscreenCanvas; scale: number }
    | undefined {
    const entry = this.cache.get(elementId);
    if (entry) {
      // Move to end (most recently used) by re-inserting
      this.cache.delete(elementId);
      this.cache.set(elementId, entry);
    }
    return entry;
  }

  set(
    elementId: string,
    canvas: HTMLCanvasElement | OffscreenCanvas,
    scale: number,
  ): void {
    // If already exists, delete first (so insertion order updates)
    if (this.cache.has(elementId)) {
      this.cache.delete(elementId);
    }

    // Evict LRU if at capacity
    while (this.cache.size >= this.maxSize) {
      const firstKey = this.cache.keys().next().value;
      if (firstKey !== undefined) {
        this.cache.delete(firstKey);
      }
    }

    this.cache.set(elementId, { canvas, scale });
  }

  delete(elementId: string): boolean {
    return this.cache.delete(elementId);
  }

  has(elementId: string): boolean {
    return this.cache.has(elementId);
  }

  clear(): void {
    this.cache.clear();
  }

  get size(): number {
    return this.cache.size;
  }
}
