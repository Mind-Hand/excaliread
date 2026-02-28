/**
 * PDF Import Service
 * Handles PDF upload, processing, and conversion to Excalidraw ContentFrame elements.
 *
 * Uses the Frame Plugin Architecture: a single "contentframe" element represents
 * the entire PDF. PDFContentPlugin renders pages with virtual scroll.
 */

import {
  loadPDFDocument,
  extractTextContent,
  pdfDocumentCache,
} from "@excaliread/excalidraw-pdf";
import {
  newContentFrameElement,
  syncInvalidIndices,
} from "@excaliread/element";

import type { ExcalidrawContentFrameElement } from "@excaliread/element/types";
import type { PDFContentState } from "@excaliread/excalidraw-pdf";
import type {
  BinaryFiles,
  ExcalidrawImperativeAPI,
} from "@excaliread/excalidraw/types";

const API_BASE_URL = "http://localhost:8000/api";

export interface PDFUploadResponse {
  id: string;
  filename: string;
  page_count: number;
  file_size: number;
  existed: boolean;
}

export class PDFImporter {
  constructor(private excalidrawAPI: ExcalidrawImperativeAPI) {}

  /**
   * Import a PDF file using the ContentFrame plugin architecture.
   * Creates ONE ContentFrame element for the entire PDF with multi-page
   * virtual scroll managed by PDFContentPlugin.
   */
  async importPDF(file: File): Promise<void> {
    try {
      // 1. Upload PDF to backend
      const uploadResponse = await this.uploadPDF(file);

      // 2. Load PDF using PDF.js
      const pdfDoc = await loadPDFDocument(file);

      // 3. Store the loaded document in the plugin's cache
      await pdfDocumentCache.get(uploadResponse.id, async () => pdfDoc);

      // 4. Gather all page info
      const pageHeights: number[] = [];
      const textContentByPage: Array<
        Array<{
          text: string;
          bounds: { x: number; y: number; width: number; height: number };
          fontSize: number;
          fontFamily: string;
        }>
      > = [];
      let pageWidth = 0;
      const scale = 2.0; // render scale for high-DPI

      for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
        const page = await pdfDoc.getPage(pageNum);
        const viewport = page.getViewport({ scale: 1.0 }); // natural size
        pageHeights.push(viewport.height);
        pageWidth = Math.max(pageWidth, viewport.width);

        // Extract text content (normalized 0-1 coordinates)
        const viewportForText = page.getViewport({ scale });
        const textItems = await extractTextContent(page, viewportForText);
        textContentByPage.push(textItems);
      }

      const pageGap = 20;

      // Compute total height: sum of all page heights + gaps between pages
      let totalHeight = 0;
      for (let i = 0; i < pageHeights.length; i++) {
        totalHeight += pageHeights[i];
        if (i < pageHeights.length - 1) {
          totalHeight += pageGap;
        }
      }

      // 5. Create ONE ContentFrame element for the entire PDF
      const contentState: PDFContentState = {
        pdfDocumentId: uploadResponse.id,
        totalPages: pdfDoc.numPages,
        renderScale: scale,
        pageHeights,
        pageWidth,
        scrollOffset: 0,
        pageGap,
        textContentByPage,
      };

      const element = newContentFrameElement({
        x: 100,
        y: 100,
        width: pageWidth,
        height: totalHeight,
        name: file.name,
        contentType: "pdf",
        contentSource: uploadResponse.id,
        contentState: contentState as unknown as Record<string, unknown>,
      });

      console.log(
        "[PDFImporter] Created single multi-page element",
        "| type:", element.type,
        "| id:", element.id,
        "| contentType:", element.contentType,
        "| totalPages:", pdfDoc.numPages,
        "| size:", pageWidth, "x", totalHeight,
      );

      // 6. Update Excalidraw scene
      const currentElements = this.excalidrawAPI.getSceneElements();
      const allElements = syncInvalidIndices([...currentElements, element]);

      this.excalidrawAPI.updateScene({
        elements: allElements,
      });

      // 7. Save scene to backend
      await this.saveScene(uploadResponse.id, allElements, {});
    } catch (error) {
      console.error("Failed to import PDF:", error);
      throw error;
    }
  }

  /**
   * Upload PDF file to backend
   */
  private async uploadPDF(file: File): Promise<PDFUploadResponse> {
    const formData = new FormData();
    formData.append("file", file);

    const response = await fetch(`${API_BASE_URL}/pdf/upload`, {
      method: "POST",
      body: formData,
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.detail || "Failed to upload PDF");
    }

    return await response.json();
  }

  /**
   * Save scene to backend
   */
  private async saveScene(
    pdfId: string,
    elements: any[],
    files: BinaryFiles,
  ): Promise<void> {
    try {
      const filesObj: Record<string, any> = {};
      for (const [id, file] of Object.entries(files)) {
        filesObj[id] = {
          id: file.id,
          mimeType: file.mimeType,
          dataURL: file.dataURL,
          created: file.created,
        };
      }

      const response = await fetch(`${API_BASE_URL}/scenes/`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          pdf_id: pdfId,
          elements,
          files: filesObj,
          app_state: {},
        }),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.detail || "Failed to save scene");
      }
    } catch (error) {
      console.warn("Failed to save scene:", error);
    }
  }

  /**
   * Load existing scene for a PDF.
   * Re-loads the PDF into the document cache so the plugin can render it.
   */
  async loadScene(pdfId: string): Promise<void> {
    try {
      const response = await fetch(`${API_BASE_URL}/scenes/${pdfId}`);

      if (!response.ok) {
        if (response.status === 404) {
          return;
        }
        throw new Error("Failed to load scene");
      }

      const data = await response.json();

      // Restore elements
      this.excalidrawAPI.updateScene({
        elements: data.elements,
      });

      // Restore files (for backward compat with older image-based scenes)
      const files: BinaryFiles = {};
      for (const [id, fileData] of Object.entries(data.files || {})) {
        files[id] = fileData as any;
      }
      if (Object.keys(files).length > 0) {
        this.excalidrawAPI.addFiles(Object.values(files));
      }
    } catch (error) {
      console.error("Failed to load scene:", error);
      throw error;
    }
  }
}
