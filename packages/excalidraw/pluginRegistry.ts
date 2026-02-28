import type { ExcalidrawContentFrameElement } from "@excaliread/element/types";

import type { AppState, StaticCanvasAppState } from "./types";

import type { StaticCanvasRenderConfig } from "./scene/types";

/**
 * Pointer event with coordinates transformed to frame-local space.
 */
export type ContentFramePointerEvent = {
  /** X coordinate relative to the content frame origin (0,0) */
  localX: number;
  /** Y coordinate relative to the content frame origin (0,0) */
  localY: number;
  /** Original canvas-space X */
  canvasX: number;
  /** Original canvas-space Y */
  canvasY: number;
  /** Original DOM event */
  nativeEvent: PointerEvent;
};

/**
 * Interface that all content plugins must implement.
 * Plugins register with the PluginRendererRegistry to handle
 * rendering and interaction for a specific contentType.
 */
export interface ContentPlugin {
  /** Unique content type identifier, e.g. "pdf", "webpage", "video" */
  type: string;

  /**
   * Render the content into the provided canvas context.
   * The context is already translated and clipped to the element bounds.
   * Draw within (0, 0, element.width, element.height).
   */
  render(
    element: ExcalidrawContentFrameElement,
    context: CanvasRenderingContext2D,
    appState: StaticCanvasAppState,
    renderConfig: StaticCanvasRenderConfig,
  ): void;

  /** Called when zoom level changes, allowing plugin to adjust render quality */
  onZoomChange?(element: ExcalidrawContentFrameElement, zoom: number): void;

  /** Pointer event handlers for Content mode interaction */
  onPointerDown?(
    element: ExcalidrawContentFrameElement,
    event: ContentFramePointerEvent,
  ): boolean;
  onPointerMove?(
    element: ExcalidrawContentFrameElement,
    event: ContentFramePointerEvent,
  ): boolean;
  onPointerUp?(
    element: ExcalidrawContentFrameElement,
    event: ContentFramePointerEvent,
  ): boolean;

  /** Lifecycle: called when element becomes visible in viewport */
  onMount?(element: ExcalidrawContentFrameElement): Promise<void>;
  /** Lifecycle: called when element leaves viewport */
  onUnmount?(element: ExcalidrawContentFrameElement): void;
  /** Lifecycle: called when element enters Content mode (double-click) */
  onActivate?(element: ExcalidrawContentFrameElement, appState?: AppState): void;
  /** Lifecycle: called when element exits Content mode (ESC) */
  onDeactivate?(element: ExcalidrawContentFrameElement, appState?: AppState): void;

  /** Handle copy event in Content mode. Return the text to copy, or null. */
  onCopy?(element: ExcalidrawContentFrameElement): string | null;

  /** Handle wheel event in Content mode. Return true if consumed. */
  onWheel?(element: ExcalidrawContentFrameElement, deltaY: number): boolean;

  /** Validate plugin-specific contentState */
  validateContentState?(state: Record<string, unknown>): boolean;
}

/**
 * Global registry mapping contentType strings to ContentPlugin implementations.
 * The render pipeline delegates to this registry for "contentframe" elements.
 */
class PluginRendererRegistry {
  private plugins = new Map<string, ContentPlugin>();

  register(plugin: ContentPlugin): void {
    if (this.plugins.has(plugin.type)) {
      console.warn(
        `PluginRendererRegistry: overwriting existing plugin for type "${plugin.type}"`,
      );
    }
    this.plugins.set(plugin.type, plugin);
  }

  unregister(type: string): void {
    this.plugins.delete(type);
  }

  get(type: string): ContentPlugin | undefined {
    return this.plugins.get(type);
  }

  has(type: string): boolean {
    return this.plugins.has(type);
  }

  getAll(): ContentPlugin[] {
    return Array.from(this.plugins.values());
  }
}

/** Singleton plugin registry instance */
export const pluginRegistry = new PluginRendererRegistry();
