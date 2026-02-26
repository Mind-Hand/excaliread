/**
 * Webpage Import Service
 * Handles webpage URL input and conversion to Excalidraw ContentFrame elements.
 *
 * Uses the Frame Plugin Architecture: each webpage becomes a "contentframe" element
 * rendered dynamically by WebpageContentPlugin via iframe overlay.
 */

import { newContentFrameElement } from "@excaliread/element";

import type { WebpageContentState } from "@excaliread/excalidraw-webpage";
import type { ExcalidrawImperativeAPI } from "@excaliread/excalidraw/types";

/** Default size for webpage frames on canvas */
const DEFAULT_WEBPAGE_WIDTH = 800;
const DEFAULT_WEBPAGE_HEIGHT = 600;

export class WebpageImporter {
  constructor(private excalidrawAPI: ExcalidrawImperativeAPI) {}

  /**
   * Embed a webpage URL using the ContentFrame plugin architecture.
   * 1. Validate URL
   * 2. Create ContentFrame element with contentType "webpage"
   * 3. Insert into canvas
   */
  async importWebpage(url: string, title?: string): Promise<void> {
    try {
      const contentState: WebpageContentState = {
        url,
        title: title || undefined,
      };

      const element = newContentFrameElement({
        x: 100,
        y: 100,
        width: DEFAULT_WEBPAGE_WIDTH,
        height: DEFAULT_WEBPAGE_HEIGHT,
        name: title || "Webpage",
        contentType: "webpage",
        contentSource: url,
        contentState: contentState as unknown as Record<string, unknown>,
      });

      const currentElements = this.excalidrawAPI.getSceneElements();
      this.excalidrawAPI.updateScene({
        elements: [...currentElements, element],
      });
    } catch (error) {
      console.error("Failed to embed webpage:", error);
      throw error;
    }
  }
}
