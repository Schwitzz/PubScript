import { Badge, Button } from "@pubscript/ui";

export function Admin() {
  return (
    <div className="ps-content">
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16 }}>
        <h1 style={{ margin: 0, fontSize: 24 }}>Admin</h1>
        <Badge variant="danger">Beta</Badge>
      </div>
      <p className="ps-settings-desc" style={{ marginBottom: 20 }}>
        Local administration: manage the device token, inspect the store, and reset persisted state.
      </p>

      <div style={{ display: "grid", gap: 12 }}>
        <div className="ps-settings-row">
          <div>
            <div className="ps-settings-label">Device token</div>
            <div className="ps-settings-desc">Unique per-device identifier for the storage adapter.</div>
          </div>
          <Button variant="secondary">Regenerate</Button>
        </div>
        <div className="ps-settings-row">
          <div>
            <div className="ps-settings-label">Store diagnostics</div>
            <div className="ps-settings-desc">Inspect the active storage backend and its health.</div>
          </div>
          <Button variant="secondary">Run</Button>
        </div>
        <div className="ps-settings-row">
          <div>
            <div className="ps-settings-label">Clear local data</div>
            <div className="ps-settings-desc">Delete all cached documents and settings.</div>
          </div>
          <Button variant="danger">Clear</Button>
        </div>
      </div>
    </div>
  );
}
