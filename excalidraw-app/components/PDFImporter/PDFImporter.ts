/**
 * PDF Import Service
 * Handles PDF upload, processing, and conversion to Excalidraw ContentFrame elements.
 *
 * Uses the Frame Plugin Architecture: each PDF page becomes a "contentframe" element
 * rendered dynamically by PDFContentPlugin via PDF.js (no static PNG images).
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
   * 1. Upload to backend
   * 2. Load PDF with PDF.js and cache it for the plugin
   * 3. Extract text positions per page
   * 4. Create ContentFrame elements (rendered dynamically by PDFContentPlugin)
   * 5. Insert into canvas
   */
  async importPDF(file: File): Promise<void> {
    try {
      // 1. Upload PDF to backend
      const uploadResponse = await this.uploadPDF(file);

      // 2. Load PDF using PDF.js
      const pdfDoc = await loadPDFDocument(file);

      // 3. Store the loaded document in the plugin's cache so PDFContentPlugin
      //    can access it during rendering (keyed by backend document ID).
      await pdfDocumentCache.get(uploadResponse.id, async () => pdfDoc);

      // 4. Process each page → create ContentFrame elements
      const elements: ExcalidrawContentFrameElement[] = [];
      const scale = 2.0; // render scale for high-DPI
      let yOffset = 100; // starting Y position

      for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
        const page = await pdfDoc.getPage(pageNum);
        const viewport = page.getViewport({ scale: 1.0 }); // natural size

        // Extract text content (normalized 0-1 coordinates)
        const viewportForText = page.getViewport({ scale });
        const textItems = await extractTextContent(page, viewportForText);

        // Create ContentFrame element via the proper factory
        const contentState: PDFContentState = {
          pdfDocumentId: uploadResponse.id,
          pageIndex: pageNum - 1,
          renderScale: scale,
          textContent: textItems,
        };

        const element = newContentFrameElement({
          x: 100,
          y: yOffset,
          width: viewport.width,
          height: viewport.height,
          name: `Page ${pageNum}`,
          contentType: "pdf",
          contentSource: uploadResponse.id,
          contentState: contentState as unknown as Record<string, unknown>,
        });

        elements.push(element);

        // Update Y offset for next page (add spacing)
        yOffset += viewport.height + 100;
      }

      // 5. Update Excalidraw scene
      // syncInvalidIndices assigns valid fractional indices to the new
      // elements (which are created with index: null) so that the Scene
      // validation doesn't throw InvalidFractionalIndexError.
      const currentElements = this.excalidrawAPI.getSceneElements();
      const allElements = syncInvalidIndices([...currentElements, ...elements]);
      this.excalidrawAPI.updateScene({
        elements: allElements,
      });

      // 6. Save scene to backend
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
      // Don't throw - saving is optional, import can still succeed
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
