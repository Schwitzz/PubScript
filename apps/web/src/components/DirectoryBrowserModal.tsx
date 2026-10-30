import { useEffect, useState } from "react";
import { Modal, Button } from "@pubscript/ui";
import { api } from "../api.js";
import { useSettings } from "../store/settings.js";

export interface DirectoryBrowserModalProps {
  open: boolean;
  initialPath: string;
  title?: string;
  onSelect: (selectedPath: string) => void;
  onClose: () => void;
}

export function DirectoryBrowserModal({
  open,
  initialPath,
  title = "Select Directory",
  onSelect,
  onClose,
}: DirectoryBrowserModalProps) {
  const serverPort = useSettings((s) => s.serverPort);
  const [currentPath, setCurrentPath] = useState<string>(initialPath || "~/Documents/PubScript");
  const [parentPath, setParentPath] = useState<string | null>(null);
  const [homePath, setHomePath] = useState<string>("~");
  const [directories, setDirectories] = useState<{ name: string; path: string }[]>([]);
  const [loading, setLoading] = useState<boolean>(false);

  const loadPath = async (targetPath: string) => {
    setLoading(true);
    try {
      const res = await api.listSystemDirectories(targetPath, serverPort);
      setCurrentPath(res.currentPath);
      setParentPath(res.parentPath);
      setHomePath(res.homePath);
      setDirectories(res.directories);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    void loadPath(initialPath || "~/Documents/PubScript");
  }, [open, initialPath]);

  return (
    <Modal
      title={title}
      open={open}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              onSelect(currentPath.trim() || "~/Documents/PubScript");
              onClose();
            }}
          >
            Select This Folder
          </Button>
        </>
      }
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <input
            type="text"
            className="ps-input"
            style={{ flex: 1, fontFamily: "var(--ps-font-mono)", fontSize: 12.5 }}
            value={currentPath}
            onChange={(e) => setCurrentPath(e.target.value)}
            placeholder="/path/to/directory"
          />
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void loadPath(currentPath)}
            disabled={loading}
          >
            Go
          </Button>
        </div>

        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {parentPath && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void loadPath(parentPath)}
              disabled={loading}
            >
              ⬆ Parent Folder
            </Button>
          )}
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void loadPath(homePath || "~")}
            disabled={loading}
          >
            🏠 Home
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void loadPath("~/Documents")}
            disabled={loading}
          >
            📄 Documents
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void loadPath("~/Documents/PubScript")}
            disabled={loading}
          >
            📚 PubScript
          </Button>
        </div>

        <div
          style={{
            maxHeight: 260,
            overflowY: "auto",
            border: "1px solid var(--ps-border)",
            borderRadius: 8,
            background: "var(--ps-bg)",
            padding: 6,
          }}
        >
          {loading ? (
            <div style={{ padding: 14, fontSize: 12.5, color: "var(--ps-text-muted)" }}>
              Loading folders…
            </div>
          ) : directories.length === 0 ? (
            <div style={{ padding: 14, fontSize: 12.5, color: "var(--ps-text-muted)" }}>
              No subfolders in this directory (you can click &ldquo;Select This Folder&rdquo; or enter any path above).
            </div>
          ) : (
            directories.map((dir) => (
              <button
                key={dir.path}
                type="button"
                onClick={() => void loadPath(dir.path)}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  width: "100%",
                  textAlign: "left",
                  padding: "7px 10px",
                  border: "none",
                  borderRadius: 6,
                  background: "transparent",
                  color: "var(--ps-text)",
                  cursor: "pointer",
                  fontSize: 13,
                }}
              >
                <span>📁</span>
                <span style={{ fontWeight: 500 }}>{dir.name}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </Modal>
  );
}
