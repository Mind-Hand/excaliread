/**
 * Video Toolbar Button
 * Injects a video embed button into the main Excalidraw shapes toolbar
 * using the ToolbarExtraButtonsTunnel.
 */

import React, { useState } from "react";

import { useTunnels } from "@excaliread/excalidraw";

import type { ExcalidrawImperativeAPI } from "@excaliread/excalidraw/types";

import { VideoImportDialog } from "./VideoImporter";

interface VideoToolbarButtonProps {
  excalidrawAPI: ExcalidrawImperativeAPI;
}

export const VideoToolbarButton: React.FC<VideoToolbarButtonProps> = ({
  excalidrawAPI,
}) => {
  const [showDialog, setShowDialog] = useState(false);
  const { ToolbarExtraButtonsTunnel } = useTunnels();

  return (
    <>
      <ToolbarExtraButtonsTunnel.In>
        <label
          className="ToolIcon ToolIcon_type_button ToolIcon_size_medium ToolIcon_type_button--show video-import-toolbar-btn"
          title="嵌入视频"
          aria-label="嵌入视频"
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
                <rect x="2" y="4" width="20" height="16" rx="2" />
                <path d="M10 9l5 3l-5 3z" fill="currentColor" stroke="none" />
              </g>
            </svg>
          </div>
        </label>
      </ToolbarExtraButtonsTunnel.In>

      {showDialog && (
        <VideoImportDialog
          excalidrawAPI={excalidrawAPI}
          onClose={() => setShowDialog(false)}
        />
      )}
    </>
  );
};
