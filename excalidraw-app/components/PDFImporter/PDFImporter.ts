/**
 * PDF Import Service
 * Handles PDF upload, processing, and conversion to Excalidraw elements
 */

import { nanoid } from "nanoid";

import {
  loadPDFDocument,
  renderPageToCanvas,
  canvasToBlob,
  blobToDataURL,
  extractTextContent,
} from "@excaliread/excalidraw-pdf";

import type { PDFPageImageElement } from "@excaliread/excalidraw-pdf";

import type { FileId } from "@excaliread/element/types";

import type { Radians } from "@excaliread/math";

import type {
  BinaryFiles,
  DataURL,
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
   * Import a PDF file
   * 1. Upload to backend
   * 2. Convert each page to image
   * 3. Extract text positions
   * 4. Create Excalidraw ImageElements
   * 5. Insert into canvas
   */
  async importPDF(file: File): Promise<void> {
    try {
      // 1. Upload PDF to backend
      const uploadResponse = await this.uploadPDF(file);

      // 2. Load PDF using PDF.js
      const pdfDoc = await loadPDFDocument(file);

      // 3. Process each page
      const elements: PDFPageImageElement[] = [];
      const files: BinaryFiles = {};

      const scale = 2.0; // 2x DPI for retina displays
      let yOffset = 100; // Starting Y position

      for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
        const page = await pdfDoc.getPage(pageNum);

        // 3a. Render page to canvas
        const canvas = await renderPageToCanvas(page, scale);

        // 3b. Convert canvas to blob and data URL
        const blob = await canvasToBlob(canvas);
        const dataURL = await blobToDataURL(blob);

        // 3c. Extract text content
        const viewport = page.getViewport({ scale });
        const textItems = await extractTextContent(page, viewport);

        // 3d. Create file entry
        const fileId = nanoid() as FileId;
        files[fileId] = {
          mimeType: "image/png",
          id: fileId,
          dataURL: dataURL as DataURL,
          created: Date.now(),
        };

        // 3e. Create PDFPageImageElement
        const element = {
          type: "image",
          id: nanoid(),
          x: 100,
          y: yOffset,
          width: viewport.width / scale,
          height: viewport.height / scale,
          fileId,
          status: "saved",
          opacity: 100,
          roughness: 0,
          strokeWidth: 1,
          strokeColor: "#000000",
          backgroundColor: "transparent",
          fillStyle: "solid",
          strokeStyle: "solid",
          angle: 0 as Radians,
          scale: [1, 1] as [1 | -1, 1 | -1],
          locked: false,
          isDeleted: false,
          groupIds: [],
          frameId: null,
          roundness: null,
          boundElements: null,
          updated: Date.now(),
          link: null,
          customData: {
            excaliread: {
              type: "pdf-page",
              pdfDocumentId: uploadResponse.id,
              pageIndex: pageNum - 1,
              originalDimensions: {
                width: viewport.width,
                height: viewport.height,
              },
              textContent: {
                items: textItems,
              },
              renderScale: scale,
            },
          },
          versionNonce: 0,
          version: 1,
          index: null as unknown as string,
          seed: Math.floor(Math.random() * 2 ** 31),
        } as unknown as PDFPageImageElement;

        elements.push(element);

        // Update Y offset for next page (add spacing)
        yOffset += viewport.height / scale + 100;
      }

      // 4. Update Excalidraw scene
      const currentElements = this.excalidrawAPI.getSceneElements();
      this.excalidrawAPI.updateScene({
        elements: [...currentElements, ...elements],
      });

      // 5. Update files
      this.excalidrawAPI.addFiles(Object.values(files));

      // 6. Save scene to backend
      await this.saveScene(
        uploadResponse.id,
        [...currentElements, ...elements],
        files,
      );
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
      // Convert BinaryFiles to plain object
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
   * Load existing scene for a PDF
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

      // Restore elements and files
      this.excalidrawAPI.updateScene({
        elements: data.elements,
      });

      // Restore files
      const files: BinaryFiles = {};
      for (const [id, fileData] of Object.entries(data.files || {})) {
        files[id] = fileData as any;
      }
      this.excalidrawAPI.addFiles(Object.values(files));
    } catch (error) {
      console.error("Failed to load scene:", error);
      throw error;
    }
  }
}
