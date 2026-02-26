/**
 * Webpage Toolbar Button
 * Injects a webpage embed button into the main Excalidraw shapes toolbar
 * using the ToolbarExtraButtonsTunnel.
 */

import React, { useState } from "react";

import { useTunnels } from "@excaliread/excalidraw";

import type { ExcalidrawImperativeAPI } from "@excaliread/excalidraw/types";

import { WebpageImportDialog } from "./WebpageImporter";

interface WebToolbarButtonProps {
  excalidrawAPI: ExcalidrawImperativeAPI;
}

export const WebToolbarButton: React.FC<WebToolbarButtonProps> = ({
  excalidrawAPI,
}) => {
  const [showDialog, setShowDialog] = useState(false);
  const { ToolbarExtraButtonsTunnel } = useTunnels();

  return (
    <>
      <ToolbarExtraButtonsTunnel.In>
        <label
          className="ToolIcon ToolIcon_type_button ToolIcon_size_medium ToolIcon_type_button--show web-import-toolbar-btn"
          title="嵌入网页"
          aria-label="嵌入网页"
          onClick={() => setShowDialog(true)}
          style={{ cursor: "pointer" }}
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
                <circle cx="12" cy="12" r="10" />
                <line x1="2" y1="12" x2="22" y2="12" />
                <path d="M12 2a15.3 15.3 0 0 1 4 10a15.3 15.3 0 0 1 -4 10a15.3 15.3 0 0 1 -4 -10a15.3 15.3 0 0 1 4 -10" />
              </g>
            </svg>
          </div>
        </label>
      </ToolbarExtraButtonsTunnel.In>

      {showDialog && (
        <WebpageImportDialog
          excalidrawAPI={excalidrawAPI}
          onClose={() => setShowDialog(false)}
        />
      )}
    </>
  );
};
