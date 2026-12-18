import { Badge, Button, toast } from "@pubscript/ui";
import { ZenCard, ZenHeader, ZenRow } from "../SettingsControls.js";

export interface ServerAboutInfo {
  online: boolean;
  status?: number;
  error?: string;
  version?: string;
  gitSha?: string;
  gitBranch?: string;
  buildTime?: string;
  runtimeMode?: "desktop" | "docker" | "web";
  nodeVersion?: string;
}

export function AboutSection({
  clientBuild,
  serverAbout,
  onRefreshStatus,
}: {
  clientBuild: { version: string; gitSha: string; gitBranch: string; buildTime: string };
  serverAbout: ServerAboutInfo | null;
  onRefreshStatus: () => void;
}) {
  const handleCopyDiagnostics = () => {
    const lines = [
      `PubScript Client: v${clientBuild.version} (${clientBuild.gitSha}, ${clientBuild.gitBranch})`,
      serverAbout?.online
        ? `PubScript Server: v${serverAbout.version ?? "unknown"} (${serverAbout.gitSha ?? "unknown"}, ${serverAbout.runtimeMode ?? "web"}, Node ${serverAbout.nodeVersion ?? ""})`
        : "PubScript Server: offline",
    ];
    void navigator.clipboard?.writeText(lines.join("\n"));
    toast.success("Copied version diagnostics to clipboard");
  };

  return (
    <div className="ps-zen-inner">
      <ZenHeader
        title="About PubScript"
        subtitle="A calm, self-hostable writing studio crafted for novelists."
      />

      <ZenCard title="Studio Build">
        <ZenRow
          label="Client"
          badge={
            <>
              <Badge variant="accent">{`v${clientBuild.version}`}</Badge>
              <Badge variant="neutral">{`rev ${clientBuild.gitSha}`}</Badge>
            </>
          }
          description={`Branch ${clientBuild.gitBranch}${
            clientBuild.buildTime
              ? ` · Built ${new Date(clientBuild.buildTime).toLocaleDateString()}`
              : ""
          }`}
        >
          <Button variant="secondary" size="sm" onClick={handleCopyDiagnostics}>
            Copy Diagnostics
          </Button>
        </ZenRow>

        <ZenRow
          label={
            <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
              <span
                className={`ps-zen-status-dot ${
                  serverAbout?.online && !serverAbout.error
                    ? "is-online"
                    : serverAbout?.online
                      ? "is-warning"
                      : "is-offline"
                }`}
              />
              <span>Host Server</span>
            </span>
          }
          badge={
            serverAbout?.online && serverAbout.version ? (
              <Badge variant="accent">{`v${serverAbout.version}`}</Badge>
            ) : undefined
          }
          description={
            serverAbout?.online && !serverAbout.error
              ? `Runtime: ${serverAbout.runtimeMode ?? "web"}${
                  serverAbout.nodeVersion ? ` · Node ${serverAbout.nodeVersion}` : ""
                }`
              : serverAbout?.online && serverAbout.error
                ? `Reachable, returned: ${serverAbout.error}`
                : "Unable to reach the PubScript host server."
          }
        >
          <Button variant="secondary" size="sm" onClick={onRefreshStatus}>
            Refresh
          </Button>
        </ZenRow>
      </ZenCard>

      <ZenCard title="Project">
        <ZenRow
          label="Open Source"
          description="Licensed under GPL-3.0-only. Releases, changelogs, and issue tracking."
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
      </ZenCard>
    </div>
  );
}
