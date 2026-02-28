/**
 * PDF Toolbar Button
 * Injects a PDF import button into the main Excalidraw shapes toolbar
 * using the ToolbarExtraButtonsTunnel.
 * Clicking the button directly opens the file browser — no intermediate dialog.
 */

import React, { useCallback, useRef, useState } from "react";

import { useTunnels } from "@excaliread/excalidraw";

import type { ExcalidrawImperativeAPI } from "@excaliread/excalidraw/types";

import { PDFImporter } from "./PDFImporter/PDFImporter";

interface PDFToolbarButtonProps {
  excalidrawAPI: ExcalidrawImperativeAPI;
}

export const PDFToolbarButton: React.FC<PDFToolbarButtonProps> = ({
  excalidrawAPI,
}) => {
  const { ToolbarExtraButtonsTunnel } = useTunnels();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);

  const handleFileSelected = useCallback(
    async (file: File) => {
      if (file.type !== "application/pdf") {
        return;
      }

      setImporting(true);

      try {
        const importer = new PDFImporter(excalidrawAPI);
        await importer.importPDF(file);
      } catch (err) {
        console.error("Import error:", err);
      } finally {
        setImporting(false);
      }
    },
    [excalidrawAPI],
  );

  const handleInputChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file) {
        handleFileSelected(file);
      }
      // Reset input so the same file can be re-selected
      e.target.value = "";
    },
    [handleFileSelected],
  );

  const handleClick = useCallback(() => {
    if (!importing) {
      fileInputRef.current?.click();
    }
  }, [importing]);

  return (
    <>
      <ToolbarExtraButtonsTunnel.In>
        <label
          className="ToolIcon ToolIcon_type_button ToolIcon_size_medium ToolIcon_type_button--show pdf-import-toolbar-btn"
          title="导入 PDF"
          aria-label="导入 PDF"
          onClick={handleClick}
          style={{ cursor: importing ? "wait" : "pointer" }}
        >
          <div className="ToolIcon__icon" aria-hidden="true">
            <svg
              aria-hidden="true"
              focusable="false"
              role="img"
              viewBox="0 0 24 24"
              fill="none"
              strokeWidth="2"
              stroke="currentColor"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <g strokeWidth="1.5">
                <path stroke="none" d="M0 0h24v24H0z" fill="none" />
                <path d="M14 3v4a1 1 0 0 0 1 1h4" />
                <path d="M17 21h-10a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2h7l5 5v11a2 2 0 0 1 -2 2z" />
                <line x1="9" y1="9" x2="10" y2="9" />
                <line x1="9" y1="13" x2="15" y2="13" />
                <line x1="9" y1="17" x2="15" y2="17" />
              </g>
            </svg>
          </div>
        </label>
      </ToolbarExtraButtonsTunnel.In>

      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,application/pdf"
        onChange={handleInputChange}
        style={{ display: "none" }}
      />
    </>
  );
};
