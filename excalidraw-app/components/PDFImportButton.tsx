/**
 * PDF Import Button
 * Adds a button to the Excalidraw toolbar for importing PDFs
 */

import React, { useState } from "react";

import type { ExcalidrawImperativeAPI } from "@excaliread/excalidraw/types";

import { PDFImportDialog } from "./PDFImporter";

interface PDFImportButtonProps {
  excalidrawAPI: ExcalidrawImperativeAPI;
}

export const PDFImportButton: React.FC<PDFImportButtonProps> = ({
  excalidrawAPI,
}) => {
  const [showDialog, setShowDialog] = useState(false);

  return (
    <>
      <button
        className="pdf-import-button"
        onClick={() => setShowDialog(true)}
        title="导入 PDF"
        aria-label="导入 PDF"
        style={{
          background: "#5c7cfa",
          color: "white",
          border: "none",
          borderRadius: "6px",
          padding: "8px 16px",
          cursor: "pointer",
          fontWeight: "500",
          fontSize: "14px",
          display: "flex",
          alignItems: "center",
          gap: "8px",
        }}
      >
        <span style={{ fontSize: "18px" }}>📄</span>
        导入 PDF
      </button>

      {showDialog && (
        <PDFImportDialog
          excalidrawAPI={excalidrawAPI}
          onClose={() => setShowDialog(false)}
        />
      )}
    </>
  );
};
