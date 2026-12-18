import { useState } from "react";
import { Badge, Button, toast } from "@pubscript/ui";
import { useSettings } from "../../../store/settings.js";
import {
  ZenCard,
  ZenDisclosure,
  ZenHeader,
  ZenRow,
  ZenSwitch,
} from "../SettingsControls.js";
import type { ServerAboutInfo } from "./AboutSection.js";

export interface WorkspaceServerProps {
  canConfigureHostNetwork: boolean;
  isDocker: boolean;
  serverOnline: boolean;
  serverAuthError: string | null;
  activeRunningHost: string;
  activeRunningPort: number | null;
  activeRunningWebPort: number | null;
  hostDraft: string;
  allowedHostsDraft: string;
  webPortDraft: string;
  portDraft: string;
  savingServerCfg: boolean;
  clientBuild: { version: string; gitSha: string; gitBranch: string; buildTime: string };
  serverAbout: ServerAboutInfo | null;
  onHostDraftChange: (v: string) => void;
  onAllowedHostsDraftChange: (v: string) => void;
  onWebPortDraftChange: (v: string) => void;
  onPortDraftChange: (v: string) => void;
  onRefreshStatus: () => void;
  onToggleServerEnabled: (enabled: boolean) => Promise<void>;
  onApplyHostAndAllowed: (overrideHost?: string, overrideAllowed?: string) => Promise<void>;
  onApplyWebPort: () => Promise<void>;
  onApplyServerPort: () => Promise<void>;
  onToggleStartOnBoot: (startOnBoot: boolean) => Promise<void>;
  initialNetworkOpen?: boolean;
  initialAboutOpen?: boolean;
}

export function WorkspaceSection(props: WorkspaceServerProps) {
  const s = useSettings();
  const reset = useSettings((st) => st.reset);
  const [confirmReset, setConfirmReset] = useState(false);

  const handleCopyDiagnostics = () => {
    const lines = [
      `PubScript Client: v${props.clientBuild.version} (${props.clientBuild.gitSha}, ${props.clientBuild.gitBranch})`,
      props.serverAbout?.online
        ? `PubScript Server: v${props.serverAbout.version ?? "unknown"} (${props.serverAbout.gitSha ?? "unknown"}, ${props.serverAbout.runtimeMode ?? "web"}, Node ${props.serverAbout.nodeVersion ?? ""})`
        : "PubScript Server: offline",
    ];
    void navigator.clipboard?.writeText(lines.join("\n"));
    toast.success("Copied version diagnostics to clipboard");
  };

  const statusDotClass = !s.serverEnabled
    ? "is-offline"
    : props.serverOnline && !props.serverAuthError
      ? "is-online"
      : props.serverOnline
        ? "is-warning"
        : "is-offline";

  const statusText = !s.serverEnabled
    ? "Local host paused"
    : props.serverOnline && props.serverAuthError
      ? "Reachable · Sign-in required"
      : props.serverOnline
        ? props.canConfigureHostNetwork
          ? `Connected · Port ${props.activeRunningPort ?? s.serverPort}`
          : "Connected to Host Server"
        : "Unable to reach host server";

  return (
    <div className="ps-zen-inner">
      <ZenHeader
        title="Host"
        subtitle={
          props.canConfigureHostNetwork
            ? "Connection status, local host settings, and build details."
            : "Live connection status and build details for your PubScript host."
        }
      />

      <ZenCard title="Status">
        <ZenRow
          label={
            <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
              <span className={`ps-zen-status-dot ${statusDotClass}`} />
              <span>{props.canConfigureHostNetwork ? "Local Host Server" : "Host Server"}</span>
            </span>
          }
          description={props.serverAuthError ?? statusText}
        >
          <Button variant="secondary" size="sm" onClick={props.onRefreshStatus}>
            Refresh
          </Button>
        </ZenRow>

        <ZenRow
          label="Manuscript Storage"
          description={
            props.canConfigureHostNetwork
              ? "Projects, chapters, and revisions are saved in your local SQLite studio."
              : "All manuscripts, revisions, and entities are stored securely on your PubScript host."
          }
        >
          <Badge variant="success">
            {props.canConfigureHostNetwork ? "Local Host" : "Host Server"}
          </Badge>
        </ZenRow>
      </ZenCard>

      {props.canConfigureHostNetwork && (
        <ZenCard title="Host Configuration">
          <ZenDisclosure
            label="Advanced: Network, Ports & Startup"
            description="Bind IP, reverse proxy allowed hosts, custom ports, and system startup."
            defaultOpen={Boolean(props.initialNetworkOpen)}
            summary={`${props.activeRunningHost || s.serverHost}:${props.activeRunningPort ?? s.serverPort}`}
          >
            <ZenRow
              label="Run Background Studio Server"
              description="Keep the local API and SQLite server running for this studio."
            >
              <ZenSwitch
                ariaLabel="Run background studio server"
                checked={s.serverEnabled}
                disabled={props.savingServerCfg}
                onChange={(checked) => void props.onToggleServerEnabled(checked)}
              />
            </ZenRow>

            <ZenRow
              label="Start on System Start"
              description="Automatically launch the PubScript server when you sign in to your computer."
            >
              <ZenSwitch
                ariaLabel="Start on system start"
                checked={s.serverStartOnBoot}
                disabled={props.savingServerCfg}
                onChange={(checked) => void props.onToggleStartOnBoot(checked)}
              />
            </ZenRow>

            <ZenRow
              label="Bind Host IP"
              description="Use 127.0.0.1 for this machine only, or 0.0.0.0 for LAN / reverse proxy."
              stacked
            >
              <div style={{ display: "flex", gap: 8, width: "100%", flexWrap: "wrap" }}>
                <input
                  type="text"
                  className="ps-zen-input ps-zen-input--mono"
                  style={{ width: 170 }}
                  value={props.hostDraft}
                  onChange={(e) => props.onHostDraftChange(e.target.value)}
                  placeholder="127.0.0.1"
                  aria-label="Bind host IP"
                />
                <Button
                  variant={props.hostDraft === "127.0.0.1" ? "primary" : "secondary"}
                  size="sm"
                  disabled={props.savingServerCfg}
                  onClick={() => void props.onApplyHostAndAllowed("127.0.0.1", props.allowedHostsDraft)}
                >
                  Localhost
                </Button>
                <Button
                  variant={props.hostDraft === "0.0.0.0" ? "primary" : "secondary"}
                  size="sm"
                  disabled={props.savingServerCfg}
                  onClick={() =>
                    void props.onApplyHostAndAllowed(
                      "0.0.0.0",
                      props.allowedHostsDraft.includes("0.0.0.0")
                        ? props.allowedHostsDraft
                        : `${props.allowedHostsDraft}, 0.0.0.0`,
                    )
                  }
                >
                  All Interfaces
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={props.savingServerCfg}
                  onClick={() => void props.onApplyHostAndAllowed()}
                >
                  Apply
                </Button>
              </div>
            </ZenRow>

            <ZenRow
              label="Allowed Hosts / Reverse Proxy Domains"
              description="Comma-separated hostnames or domains permitted to reach this server."
              stacked
            >
              <div style={{ display: "flex", gap: 8, width: "100%", flexWrap: "wrap" }}>
                <input
                  type="text"
                  className="ps-zen-input ps-zen-input--mono"
                  style={{ flex: 1, minWidth: 200 }}
                  value={props.allowedHostsDraft}
                  onChange={(e) => props.onAllowedHostsDraftChange(e.target.value)}
                  placeholder="localhost, 127.0.0.1, https://write.example.com"
                  aria-label="Allowed hosts and domains"
                />
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={props.savingServerCfg}
                  onClick={() =>
                    void props.onApplyHostAndAllowed(
                      props.hostDraft,
                      props.allowedHostsDraft.includes("*")
                        ? props.allowedHostsDraft
                        : `${props.allowedHostsDraft}, 0.0.0.0, *`,
                    )
                  }
                >
                  + Allow All
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  disabled={props.savingServerCfg}
                  onClick={() => void props.onApplyHostAndAllowed()}
                >
                  Save
                </Button>
              </div>
            </ZenRow>

            <ZenRow
              label="Web App Port"
              description={`Secondary web UI port (active: ${props.activeRunningWebPort ?? s.webPort}).`}
            >
              <input
                type="number"
                className="ps-zen-input"
                min={1024}
                max={65535}
                style={{ width: 96 }}
                value={props.webPortDraft}
                onChange={(e) => props.onWebPortDraftChange(e.target.value)}
                aria-label="Web app port"
              />
              <Button
                variant="secondary"
                size="sm"
                disabled={props.savingServerCfg}
                onClick={() => void props.onApplyWebPort()}
              >
                Apply
              </Button>
            </ZenRow>

            <ZenRow
              label="API Server Port"
              description={`Primary API & SQLite port (active: ${props.activeRunningPort ?? s.serverPort}).`}
            >
              <input
                type="number"
                className="ps-zen-input"
                min={1024}
                max={65535}
                style={{ width: 96 }}
                value={props.portDraft}
                onChange={(e) => props.onPortDraftChange(e.target.value)}
                aria-label="API server port"
              />
              <Button
                variant="secondary"
                size="sm"
                disabled={props.savingServerCfg}
                onClick={() => void props.onApplyServerPort()}
              >
                Apply
              </Button>
            </ZenRow>
          </ZenDisclosure>
        </ZenCard>
      )}

      <ZenCard>
        <ZenDisclosure
          label="About PubScript"
          description="Version, server runtime, diagnostics, and project links."
          defaultOpen={Boolean(props.initialAboutOpen)}
          summary={`v${props.clientBuild.version}`}
        >
          <ZenRow
            label="Client Build"
            badge={
              <>
                <Badge variant="accent">{`v${props.clientBuild.version}`}</Badge>
                <Badge variant="neutral">{`rev ${props.clientBuild.gitSha}`}</Badge>
              </>
            }
            description={`Branch ${props.clientBuild.gitBranch}${
              props.clientBuild.buildTime
                ? ` · Built ${new Date(props.clientBuild.buildTime).toLocaleDateString()}`
                : ""
            }`}
          >
            <Button variant="secondary" size="sm" onClick={handleCopyDiagnostics}>
              Copy Diagnostics
            </Button>
          </ZenRow>

          <ZenRow
            label="Host Runtime"
            badge={
              props.serverAbout?.online && props.serverAbout.version ? (
                <Badge variant="accent">{`v${props.serverAbout.version}`}</Badge>
              ) : undefined
            }
            description={
              props.serverAbout?.online && !props.serverAbout.error
                ? `${props.serverAbout.runtimeMode ?? "web"}${
                    props.serverAbout.nodeVersion ? ` · Node ${props.serverAbout.nodeVersion}` : ""
                  }`
                : props.serverAbout?.online && props.serverAbout.error
                  ? `Reachable, returned: ${props.serverAbout.error}`
                  : "Unable to reach the PubScript host server."
            }
          />

          <ZenRow
            label="Open Source"
            description="Licensed under GPL-3.0-only."
          >
            <a
              href="https://github.com/Schwitzz/PubScript/releases"
              target="_blank"
              rel="noreferrer"
              className="ps-btn ps-btn--secondary ps-btn--sm"
              style={{ textDecoration: "none" }}
            >
              Releases
            </a>
            <a
              href="https://git.abkc.xyz/Schwitz/PubScript/issues"
              target="_blank"
              rel="noreferrer"
              className="ps-btn ps-btn--secondary ps-btn--sm"
              style={{ textDecoration: "none" }}
            >
              Issues
            </a>
          </ZenRow>
        </ZenDisclosure>
      </ZenCard>

      <ZenCard title="Preferences">
        <ZenRow
          label="Reset Preferences"
          description="Restore default theme, typography, and studio preferences on this device."
        >
          {confirmReset ? (
            <div style={{ display: "flex", gap: 6 }}>
              <Button variant="secondary" size="sm" onClick={() => setConfirmReset(false)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                size="sm"
                onClick={() => {
                  reset();
                  setConfirmReset(false);
                  toast.info("Preferences restored to defaults");
                }}
              >
                Confirm Reset
              </Button>
            </div>
          ) : (
            <Button variant="secondary" size="sm" onClick={() => setConfirmReset(true)}>
              Reset…
            </Button>
          )}
        </ZenRow>
      </ZenCard>
    </div>
  );
}
