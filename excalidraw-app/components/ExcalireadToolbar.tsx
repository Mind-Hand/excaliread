/**
 * Excaliread Toolbar
 * Adds PDF import functionality to Excalidraw
 */

import React, { useState, useEffect } from "react";

import type { ExcalidrawImperativeAPI } from "@excaliread/excalidraw/types";

import { PDFImportDialog } from "./PDFImporter";

import "./ExcalireadToolbar.scss";

interface ExcalireadToolbarProps {
  excalidrawAPI: ExcalidrawImperativeAPI | null;
}

export const ExcalireadToolbar: React.FC<ExcalireadToolbarProps> = ({
  excalidrawAPI,
}) => {
  const [showImportDialog, setShowImportDialog] = useState(false);
  const [isReady, setIsReady] = useState(false);

  useEffect(() => {
    // Wait for Excalidraw API to be ready
    if (excalidrawAPI) {
      setIsReady(true);
      // Expose API globally for testing
      (window as any).excalidrawAPI = excalidrawAPI;
    }
  }, [excalidrawAPI]);

  if (!isReady || !excalidrawAPI) {
    return null;
  }

  return (
    <>
      <div className="excaliread-toolbar">
        <div className="excaliread-toolbar__brand">
          <span className="excaliread-toolbar__logo">📚</span>
          <span className="excaliread-toolbar__title">Excaliread</span>
        </div>

        <button
          className="excaliread-toolbar__btn excaliread-toolbar__btn--primary"
          onClick={() => setShowImportDialog(true)}
          title="导入 PDF 文档"
        >
          <span className="excaliread-toolbar__btn-icon">📄</span>
          <span className="excaliread-toolbar__btn-text">导入 PDF</span>
        </button>

        <div className="excaliread-toolbar__info">
          <span className="excaliread-toolbar__badge">MVP</span>
          <span className="excaliread-toolbar__version">v0.1.0</span>
        </div>
      </div>

      {showImportDialog && (
        <PDFImportDialog
          excalidrawAPI={excalidrawAPI}
          onClose={() => setShowImportDialog(false)}
        />
      )}
    </>
  );
};
