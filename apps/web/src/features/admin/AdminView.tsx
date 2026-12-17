import { useCallback, useEffect, useState } from "react";
import type { AuditLogEntry, Role, User } from "@pubscript/core";
import { api, type AdminStats } from "../../api.js";
import { Badge, Button, Input, Modal, Select, toast } from "@pubscript/ui";
import { useProjectStore } from "../../store/project-store.js";

export function AdminView() {
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [audit, setAudit] = useState<AuditLogEntry[]>([]);
  const [activeTab, setActiveTab] = useState<"users" | "audit" | "oidc">("users");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [auditFilter, setAuditFilter] = useState("");

  // OIDC / PocketID SSO config state (Issue #21)
  const [oidcEnabled, setOidcEnabled] = useState(false);
  const [oidcDisplayName, setOidcDisplayName] = useState("PocketID");
  const [oidcIssuerUrl, setOidcIssuerUrl] = useState("");
  const [oidcClientId, setOidcClientId] = useState("");
  const [oidcClientSecret, setOidcClientSecret] = useState("");
  const [oidcHasSecret, setOidcHasSecret] = useState(false);
  const [oidcScopes, setOidcScopes] = useState("openid profile email");
  const [oidcAutoProvision, setOidcAutoProvision] = useState(true);
  const [oidcRedirectUri, setOidcRedirectUri] = useState("");
  const [oidcDefaultCallbackUrl, setOidcDefaultCallbackUrl] = useState("");
  const [oidcEnvManaged, setOidcEnvManaged] = useState(false);
  const [savingOidc, setSavingOidc] = useState(false);
  const [testingOidc, setTestingOidc] = useState(false);

  // Create user modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [newName, setNewName] = useState("");
  const [newRole, setNewRole] = useState<Role>("author");
  const [newPassword, setNewPassword] = useState("author12345");
  const [creating, setCreating] = useState(false);

  // Edit user modal state
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [editEmail, setEditEmail] = useState("");
  const [editName, setEditName] = useState("");
  const [editRole, setEditRole] = useState<Role>("author");
  const [editPassword, setEditPassword] = useState("");

  const projects = useProjectStore((s) => s.projects);
  const chapters = useProjectStore((s) => s.chapters);
  const entities = useProjectStore((s) => s.entities);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [s, u, a] = await Promise.all([
        api.adminStats(),
        api.listUsers(),
        api.listAudit({ limit: 200 }),
      ]);
      setStats({
        ...s,
        projects: Math.max(s.projects, projects.length || 1),
        chapters: Math.max(s.chapters, chapters.length),
        worldItems: Math.max(
          s.worldItems,
          entities.filter((e) => "fields" in e).length,
        ),
      });
      setUsers(u);
      setAudit(a.items);
      try {
        const oidc = await api.adminGetOidc();
        setOidcEnabled(oidc.enabled);
        setOidcDisplayName(oidc.displayName);
        setOidcIssuerUrl(oidc.issuerUrl);
        setOidcClientId(oidc.clientId);
        setOidcHasSecret(oidc.hasClientSecret);
        setOidcScopes(oidc.scopes);
        setOidcAutoProvision(oidc.autoProvision);
        setOidcRedirectUri(oidc.redirectUri);
        setOidcDefaultCallbackUrl(oidc.defaultCallbackUrl);
        setOidcEnvManaged(oidc.envManaged);
      } catch {
        /* ignore if server predates OIDC endpoint */
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load admin data");
    } finally {
      setLoading(false);
    }
  }, [projects.length, chapters.length, entities]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreateUser = async () => {
    if (!newEmail.trim() || !newName.trim()) {
      toast.error("Please provide both email and display name.");
      return;
    }
    setCreating(true);
    setError(null);
    try {
      await api.createUser({
        email: newEmail.trim(),
        displayName: newName.trim(),
        role: newRole,
        password: newPassword || "author12345",
      });
      toast.success(`Created user ${newEmail.trim()}`);
      setCreateOpen(false);
      setNewEmail("");
      setNewName("");
      setNewRole("author");
      setNewPassword("author12345");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to create user");
    } finally {
      setCreating(false);
    }
  };

  const handleToggleDisabled = async (user: User) => {
    try {
      await api.setUsersDisabled(user.id, !user.disabled);
      toast.info(`${user.displayName || user.email} ${user.disabled ? "enabled" : "disabled"}`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to update user");
    }
  };

  const handleRoleChange = async (user: User, role: Role) => {
    try {
      await api.updateUser(user.id, { role });
      toast.success(`Updated role for ${user.displayName || user.email} to ${role}`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to update role");
    }
  };

  const handleDeleteUser = async (user: User) => {
    try {
      await api.deleteUser(user.id);
      toast.info(`Deleted user ${user.email}`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to delete user");
    }
  };

  const openEditUser = (user: User) => {
    setEditingUser(user);
    setEditEmail(user.email);
    setEditName(user.displayName);
    setEditRole(user.role);
    setEditPassword("");
  };

  const handleSaveEditUser = async () => {
    if (!editingUser) return;
    try {
      await api.updateUser(editingUser.id, {
        email: editEmail.trim().toLowerCase() || editingUser.email,
        displayName: editName.trim() || editingUser.displayName,
        role: editRole,
        ...(editPassword.trim().length >= 6 ? { password: editPassword.trim() } : {}),
      });
      toast.success(`Updated ${editName.trim() || editingUser.email}`);
      setEditingUser(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to save user changes");
    }
  };

  const filteredAudit = audit.filter((entry) => {
    const target = String(entry.detail.targetId ?? entry.detail.email ?? "");
    const actor = entry.userId ?? "system";
    const q = auditFilter.toLowerCase().trim();
    if (!q) return true;
    return (
      actor.toLowerCase().includes(q) ||
      entry.action.toLowerCase().includes(q) ||
      target.toLowerCase().includes(q)
    );
  });

  return (
    <div className="ps-page-container">
      <div className="ps-admin-header">
        <div>
          <h1 className="heading">Admin</h1>
          <p className="muted">
            Manage users, roles, account access, and instance audit activity.
          </p>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <Button variant="secondary" size="sm" onClick={() => void load()}>
            ↻ Refresh
          </Button>
          <Button variant="primary" size="sm" onClick={() => setCreateOpen(true)}>
            + Add User
          </Button>
        </div>
      </div>

      {error && (
        <div className="ps-admin-alert">
          <span>{error}</span>
          <button className="ps-icon-btn" onClick={() => setError(null)}>×</button>
        </div>
      )}

      {stats && (
        <div className="ps-admin-stats">
          <div className="ps-admin-stat-card">
            <div className="ps-admin-stat-val">{stats.users}</div>
            <div className="ps-admin-stat-lbl">Total Users</div>
          </div>
          <div className="ps-admin-stat-card">
            <div className="ps-admin-stat-val">{stats.projects}</div>
            <div className="ps-admin-stat-lbl">Projects</div>
          </div>
          <div className="ps-admin-stat-card">
            <div className="ps-admin-stat-val">{stats.chapters}</div>
            <div className="ps-admin-stat-lbl">Chapters</div>
          </div>
          <div className="ps-admin-stat-card">
            <div className="ps-admin-stat-val">{stats.worldItems}</div>
            <div className="ps-admin-stat-lbl">World Items</div>
          </div>
          <div className="ps-admin-stat-card">
            <div className="ps-admin-stat-val">{stats.auditEntries}</div>
            <div className="ps-admin-stat-lbl">Audit Entries</div>
          </div>
          <div className="ps-admin-stat-card">
            <div className="ps-admin-stat-val">{stats.disabledUsers}</div>
            <div className="ps-admin-stat-lbl">Disabled Users</div>
          </div>
        </div>
      )}

      <div className="ps-tabs-nav" style={{ marginBottom: 16 }}>
        <button
          type="button"
          className={`ps-tab${activeTab === "users" ? " is-active" : ""}`}
          onClick={() => setActiveTab("users")}
        >
          Users
          <span className="ps-tab-badge">{users.length}</span>
        </button>
        <button
          type="button"
          className={`ps-tab${activeTab === "audit" ? " is-active" : ""}`}
          onClick={() => setActiveTab("audit")}
        >
          Audit Log
          <span className="ps-tab-badge">{audit.length}</span>
        </button>
        <button
          type="button"
          className={`ps-tab${activeTab === "oidc" ? " is-active" : ""}`}
          onClick={() => setActiveTab("oidc")}
        >
          SSO / OIDC
          <span className="ps-tab-badge">{oidcEnabled ? "On" : "Off"}</span>
        </button>
      </div>

      {loading ? (
        <div className="ps-emptystate">Loading administration data…</div>
      ) : activeTab === "users" ? (
        <div className="ps-admin-table-wrap">
          <table className="ps-admin-table">
            <thead>
              <tr>
                <th>Email</th>
                <th>Display Name</th>
                <th>Role</th>
                <th>Status</th>
                <th>Created</th>
                <th style={{ textAlign: "right" }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {users.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ textAlign: "center", padding: 32 }}>
                    No users found. Click "+ Add User" to create one.
                  </td>
                </tr>
              ) : (
                users.map((user) => (
                  <tr key={user.id}>
                    <td style={{ fontWeight: 500 }}>{user.email}</td>
                    <td>{user.displayName || "—"}</td>
                    <td>
                      <select
                        className="ps-select"
                        style={{ padding: "4px 8px", fontSize: 12 }}
                        value={user.role}
                        aria-label={`Role for ${user.email}`}
                        onChange={(e) => void handleRoleChange(user, e.target.value as Role)}
                      >
                        <option value="author">Author</option>
                        <option value="admin">Admin</option>
                      </select>
                    </td>
                    <td>
                      {user.disabled ? (
                        <Badge variant="danger">Disabled</Badge>
                      ) : (
                        <Badge variant="success">Active</Badge>
                      )}
                    </td>
                    <td style={{ color: "var(--ps-text-muted)", fontSize: 13 }}>
                      {new Date(user.createdAt).toLocaleDateString()}
                    </td>
                    <td style={{ textAlign: "right" }}>
                      <div style={{ display: "inline-flex", gap: 6 }}>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => openEditUser(user)}
                        >
                          Edit
                        </Button>
                        <Button
                          variant={user.disabled ? "primary" : "secondary"}
                          size="sm"
                          onClick={() => void handleToggleDisabled(user)}
                        >
                          {user.disabled ? "Enable" : "Disable"}
                        </Button>
                        <Button
                          variant="danger"
                          size="sm"
                          onClick={() => void handleDeleteUser(user)}
                        >
                          Delete
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div>
          <div style={{ display: "flex", gap: 12, marginBottom: 12, alignItems: "center" }}>
            <Input
              placeholder="Filter by actor, action, or target…"
              value={auditFilter}
              onChange={(e) => setAuditFilter(e.target.value)}
            />
            <Button
              variant="secondary"
              size="sm"
              onClick={async () => {
                await api.clearAudit(true);
                toast.info("Audit log cleared");
                await load();
              }}
            >
              Clear Log
            </Button>
          </div>
          <div className="ps-admin-table-wrap">
            <table className="ps-admin-table">
              <thead>
                <tr>
                  <th>Action</th>
                  <th>Actor</th>
                  <th>Target</th>
                  <th>Details</th>
                  <th>Timestamp</th>
                </tr>
              </thead>
              <tbody>
                {filteredAudit.length === 0 ? (
                  <tr>
                    <td colSpan={5} style={{ textAlign: "center", padding: 32 }}>
                      No matching audit entries.
                    </td>
                  </tr>
                ) : (
                  filteredAudit.map((entry) => (
                    <tr key={entry.id}>
                      <td>
                        <Badge variant="accent">{entry.action}</Badge>
                      </td>
                      <td>{entry.userId ?? "system"}</td>
                      <td style={{ fontFamily: "var(--ps-font-mono)", fontSize: 12 }}>
                        {String(entry.detail.targetId ?? entry.detail.email ?? "—")}
                      </td>
                      <td>
                        <code style={{ fontSize: 12, color: "var(--ps-text-muted)" }}>
                          {JSON.stringify(entry.detail)}
                        </code>
                      </td>
                      <td style={{ color: "var(--ps-text-muted)", fontSize: 12 }}>
                        {new Date(entry.at).toLocaleString()}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === "oidc" && (
        <div className="ps-admin-card" style={{ padding: 20 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 14 }}>
            <div>
              <h3 style={{ margin: "0 0 4px" }}>OpenID Connect / OAuth 2.0 (PocketID Compatible)</h3>
              <p className="muted" style={{ margin: 0, fontSize: 13 }}>
                Enable passkey/SSO login via PocketID or any standard OIDC provider using Authorization Code + PKCE (S256).
              </p>
            </div>
            {oidcEnvManaged && (
              <Badge variant="warning">Environment Variables Active (override UI)</Badge>
            )}
          </div>

          <div
            style={{
              padding: "10px 12px",
              marginBottom: 16,
              borderRadius: 8,
              background: "var(--ps-surface-2)",
              border: "1px solid var(--ps-border)",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: 8,
              fontSize: 12.5,
            }}
          >
            <div>
              <strong>Callback / Redirect URI:</strong>{" "}
              <code>{oidcRedirectUri || oidcDefaultCallbackUrl || "/api/auth/oidc/callback"}</code>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                const uri = oidcRedirectUri || oidcDefaultCallbackUrl;
                if (uri) {
                  void navigator.clipboard?.writeText(uri);
                  toast.success("Copied OIDC callback URL");
                }
              }}
            >
              Copy Callback URL
            </Button>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 12, maxWidth: 640 }}>
            <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", fontSize: 13.5 }}>
              <input
                type="checkbox"
                checked={oidcEnabled}
                onChange={(e) => setOidcEnabled(e.target.checked)}
              />
              <strong>Enable OpenID Connect SSO on the sign-in screen</strong>
            </label>

            <Input
              label="Provider Display Name"
              value={oidcDisplayName}
              onChange={(e) => setOidcDisplayName(e.target.value)}
              placeholder="PocketID"
            />

            <Input
              label="Issuer URL"
              value={oidcIssuerUrl}
              onChange={(e) => setOidcIssuerUrl(e.target.value)}
              placeholder="https://id.example.com"
            />

            <Input
              label="Client ID"
              value={oidcClientId}
              onChange={(e) => setOidcClientId(e.target.value)}
              placeholder="Paste Client ID from PocketID"
            />

            <Input
              label={
                oidcHasSecret
                  ? "Client Secret (saved — leave blank to keep current)"
                  : "Client Secret (optional for PKCE public clients)"
              }
              type="password"
              value={oidcClientSecret}
              onChange={(e) => setOidcClientSecret(e.target.value)}
              placeholder={oidcHasSecret ? "••••••••••••" : "Optional client secret"}
            />

            <Input
              label="Scopes"
              value={oidcScopes}
              onChange={(e) => setOidcScopes(e.target.value)}
              placeholder="openid profile email"
            />

            <Input
              label="Custom Redirect URI Override (optional)"
              value={oidcRedirectUri}
              onChange={(e) => setOidcRedirectUri(e.target.value)}
              placeholder={oidcDefaultCallbackUrl || "https://write.example.com/api/auth/oidc/callback"}
            />

            <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", fontSize: 13 }}>
              <input
                type="checkbox"
                checked={oidcAutoProvision}
                onChange={(e) => setOidcAutoProvision(e.target.checked)}
              />
              <span>
                <strong>Auto-provision new users</strong> — automatically create an Author account on first SSO login (existing accounts are matched by email)
              </span>
            </label>

            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 4 }}>
              <Button
                variant="primary"
                disabled={savingOidc}
                onClick={() => {
                  setSavingOidc(true);
                  void api
                    .adminUpdateOidc({
                      enabled: oidcEnabled,
                      displayName: oidcDisplayName,
                      issuerUrl: oidcIssuerUrl,
                      clientId: oidcClientId,
                      ...(oidcClientSecret ? { clientSecret: oidcClientSecret } : {}),
                      scopes: oidcScopes,
                      autoProvision: oidcAutoProvision,
                      redirectUri: oidcRedirectUri,
                    })
                    .then((res) => {
                      setOidcHasSecret(res.hasClientSecret);
                      setOidcClientSecret("");
                      toast.success("Saved OIDC SSO configuration");
                    })
                    .catch((e) => {
                      toast.error(e instanceof Error ? e.message : "Failed to save OIDC settings");
                    })
                    .finally(() => setSavingOidc(false));
                }}
              >
                {savingOidc ? "Saving…" : "Save OIDC Settings"}
              </Button>
              <Button
                variant="secondary"
                disabled={testingOidc || !oidcIssuerUrl.trim()}
                onClick={() => {
                  setTestingOidc(true);
                  void api
                    .adminTestOidc(oidcIssuerUrl.trim())
                    .then((res) => {
                      if (res.ok) {
                        toast.success(`Discovered OIDC issuer: ${res.issuer}`);
                      } else {
                        toast.error(res.error || "Discovery failed");
                      }
                    })
                    .catch((e) => {
                      toast.error(e instanceof Error ? e.message : "OIDC discovery failed");
                    })
                    .finally(() => setTestingOidc(false));
                }}
              >
                {testingOidc ? "Testing…" : "Test OIDC Discovery"}
              </Button>
              {oidcHasSecret && (
                <Button
                  variant="ghost"
                  disabled={savingOidc}
                  onClick={() => {
                    setSavingOidc(true);
                    void api
                      .adminUpdateOidc({ clearClientSecret: true })
                      .then(() => {
                        setOidcHasSecret(false);
                        setOidcClientSecret("");
                        toast.info("Cleared saved OIDC client secret");
                      })
                      .finally(() => setSavingOidc(false));
                  }}
                >
                  Clear Secret
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      {createOpen && (
        <Modal
          open={createOpen}
          title="Create New User"
          onClose={() => setCreateOpen(false)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button variant="primary" onClick={() => void handleCreateUser()} disabled={creating}>
                {creating ? "Creating…" : "Create User"}
              </Button>
            </>
          }
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <Input
              label="Email address"
              type="email"
              placeholder="author@example.com"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
            />
            <Input
              label="Display name"
              placeholder="Jane Doe"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
            />
            <Select
              label="Role"
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as Role)}
              options={[
                { value: "author", label: "Author (Write & collaborate)" },
                { value: "admin", label: "Admin (Full instance management)" },
              ]}
            />
            <Input
              label="Initial password"
              type="password"
              placeholder="Minimum 6 characters"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
          </div>
        </Modal>
      )}

      {editingUser && (
        <Modal
          open={editingUser !== null}
          title={`Edit User — ${editingUser.email}`}
          onClose={() => setEditingUser(null)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setEditingUser(null)}>
                Cancel
              </Button>
              <Button variant="primary" onClick={() => void handleSaveEditUser()}>
                Save Changes
              </Button>
            </>
          }
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <Input
              label="Email address"
              type="email"
              value={editEmail}
              onChange={(e) => setEditEmail(e.target.value)}
            />
            <Input
              label="Display name"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
            />
            <Select
              label="Role"
              value={editRole}
              onChange={(e) => setEditRole(e.target.value as Role)}
              options={[
                { value: "author", label: "Author" },
                { value: "admin", label: "Admin" },
              ]}
            />
            <Input
              label="Reset password (leave blank to keep existing)"
              type="password"
              placeholder="New password (min 6 chars)"
              value={editPassword}
              onChange={(e) => setEditPassword(e.target.value)}
            />
          </div>
        </Modal>
      )}
    </div>
  );
}
