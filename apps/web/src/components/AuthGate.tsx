import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { User } from "@pubscript/core";
import { Badge, Button, toast } from "@pubscript/ui";
import { api } from "../api.js";
import { useProjectStore } from "../store/project-store.js";
import { useSettings } from "../store/settings.js";

interface AuthContextValue {
  user: User | null;
  logout: () => Promise<void>;
  refreshAuth: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  logout: async () => {},
  refreshAuth: async () => {},
});

export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}

function scorePassword(pw: string): { score: number; label: string; color: string } {
  const safe = typeof pw === "string" ? pw : "";
  if (!safe) return { score: 0, label: "Enter a password", color: "var(--ps-text-muted)" };
  let score = 0;
  if (safe.length >= 8) score += 1;
  if (safe.length >= 12) score += 1;
  if (/[a-z]/.test(safe) && /[A-Z]/.test(safe)) score += 1;
  if (/\d/.test(safe)) score += 1;
  if (/[^a-zA-Z0-9]/.test(safe)) score += 1;

  if (safe.length < 8) {
    return { score: 1, label: "Too short (minimum 8 characters)", color: "var(--ps-danger)" };
  }
  if (score <= 2) {
    return { score: 2, label: "Fair", color: "var(--ps-warning)" };
  }
  if (score === 3) {
    return { score: 3, label: "Good", color: "var(--ps-accent)" };
  }
  return { score: 4, label: "Strong (Argon2id ready)", color: "var(--ps-success)" };
}

export function AuthGate({ children }: { children: React.ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [initialized, setInitialized] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [user, setUser] = useState<User | null>(null);

  // Setup / Login form state
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [oidc, setOidc] = useState<{ enabled: boolean; displayName: string }>({
    enabled: false,
    displayName: "PocketID",
  });

  const refreshAuth = useCallback(async () => {
    try {
      const [status, oidcCfg] = await Promise.all([
        api.authStatus(),
        api.oidcConfig(),
      ]);
      setInitialized(status.initialized);
      setAuthenticated(status.authenticated);
      setUser(status.user);
      setOidc(oidcCfg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const oidcErr = params.get("oidc_error");
      if (oidcErr) {
        const messages: Record<string, string> = {
          account_disabled: "Your account has been disabled by an administrator.",
          account_not_found: "No PubScript account matches your SSO email (auto-provisioning is disabled).",
          email_claim_missing: "Your identity provider did not return an email address.",
          invalid_or_expired_state: "SSO login expired or was already used. Please try again.",
          token_exchange_failed: "Could not complete SSO token exchange with identity provider.",
          oidc_discovery_failed: "Could not reach the configured OpenID Connect provider.",
        };
        setError(messages[oidcErr] ?? `SSO sign-in failed (${oidcErr})`);
        params.delete("oidc_error");
        const cleanUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ""}${window.location.hash}`;
        window.history.replaceState({}, "", cleanUrl);
      }
    }
  }, []);

  useEffect(() => {
    void refreshAuth();
    // Re-sync auth state when user switches from Desktop App to Web App tab
    const onFocus = () => {
      void refreshAuth();
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refreshAuth]);

  useEffect(() => {
    if (authenticated) {
      void useProjectStore.getState().init();
      const portHint = useSettings.getState().serverPort;
      void api.getServerConfig(portHint).then((cfg) => {
        if (cfg.online && cfg.ok) {
          useSettings.getState().set({
            ...(cfg.projectDirectory ? { projectDirectory: cfg.projectDirectory } : {}),
            ...(cfg.host ? { serverHost: cfg.host } : {}),
            ...(cfg.allowedHosts ? { allowedHosts: cfg.allowedHosts } : {}),
            ...(cfg.port ? { serverPort: cfg.port } : {}),
            ...(cfg.webPort ? { webPort: cfg.webPort } : {}),
            ...(cfg.runtimeMode ? { hostRuntimeMode: cfg.runtimeMode } : {}),
          });
        } else {
          void api.getAbout(portHint).then((about) => {
            if (about.online && about.runtimeMode) {
              useSettings.getState().set({ hostRuntimeMode: about.runtimeMode });
            }
          });
        }
      });
    }
  }, [authenticated]);

  const logout = useCallback(async () => {
    await api.logout();
    setAuthenticated(false);
    setUser(null);
    setPassword("");
    toast.info("Signed out of PubScript");
  }, []);

  const strength = useMemo(() => scorePassword(password), [password]);

  const handleSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanName = String(displayName ?? "").trim();
    const cleanEmail = String(email ?? "").trim().toLowerCase();
    const safePw = String(password ?? "");
    const safeConfirm = String(confirmPassword ?? "");

    if (!cleanName) {
      setError("Please enter an administrator display name.");
      return;
    }
    if (!cleanEmail || !cleanEmail.includes("@")) {
      setError("Please enter a valid administrator email address.");
      return;
    }
    if (safePw.length < 8) {
      setError("Password must be at least 8 characters long.");
      return;
    }
    if (safePw !== safeConfirm) {
      setError("Passwords do not match.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.setupAdmin({
        email: cleanEmail,
        displayName: cleanName,
        password: safePw,
      });
      setInitialized(true);
      setAuthenticated(true);
      setUser(res.user);
      setPassword("");
      setConfirmPassword("");
      toast.success(`Welcome, ${res.user.displayName}! Administrator account created.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to create administrator account.";
      if (msg.includes("already_initialized") || msg.includes("already been")) {
        // Admin was already created in Desktop App — switch straight to Login view
        setInitialized(true);
        setError("Administrator account already exists. Please sign in with your credentials.");
      } else {
        setError(msg);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanEmail = String(email ?? "").trim().toLowerCase();
    const safePw = String(password ?? "");
    if (!cleanEmail || !safePw) {
      setError("Please enter your email and password.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.login(cleanEmail, safePw);
      setAuthenticated(true);
      setUser(res.user);
      setPassword("");
      toast.success(`Signed in as ${res.user.displayName}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invalid email or password.");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div
        style={{
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "var(--ps-bg)",
          color: "var(--ps-text-muted)",
          fontFamily: "var(--ps-font-ui)",
        }}
      >
        <span>Verifying session security…</span>
      </div>
    );
  }

  if (!initialized || !authenticated) {
    const isFirstInstall = !initialized;
    return (
      <div
         translate="no"
        style={{
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: 24,
          background:
            "radial-gradient(circle at 50% 0%, color-mix(in srgb, var(--ps-accent) 14%, var(--ps-bg)), var(--ps-bg) 70%)",
          color: "var(--ps-text)",
          fontFamily: "var(--ps-font-ui)",
        }}
      >
        <div
          style={{
            width: "min(440px, 100%)",
            background: "var(--ps-surface)",
            border: "1px solid var(--ps-border)",
            borderRadius: 14,
            padding: "28px 28px 24px",
            boxShadow: "0 24px 64px rgba(0, 0, 0, 0.45)",
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", marginBottom: 20 }}>
            <img
              src="/logo.svg"
              alt="PubScript"
              style={{ width: 72, height: 72, objectFit: "contain", marginBottom: 10 }}
            />
            <div style={{ display: "flex", gap: 6, alignItems: "center", marginBottom: 8 }}>
              <Badge variant={isFirstInstall ? "accent" : "success"}>
                {isFirstInstall ? "🔒 First-Install Security Setup" : "🔒 Authenticated Access Required"}
              </Badge>
            </div>
            <h1 style={{ margin: "0 0 6px", fontSize: 20, fontWeight: 700 }}>
              <span>{isFirstInstall ? "Create Administrator Account" : "Sign in to PubScript"}</span>
            </h1>
            <p style={{ margin: 0, fontSize: 13, color: "var(--ps-text-muted)", lineHeight: 1.45 }}>
              <span>
                {isFirstInstall
                  ? "Welcome to PubScript. Create your initial Administrator account to secure your local studio and self-hosted web access."
                  : "Enter your credentials to unlock your manuscripts and studio workspace."}
              </span>
            </p>
          </div>

          {error && (
            <div
              role="alert"
              style={{
                padding: "10px 12px",
                marginBottom: 14,
                borderRadius: 8,
                border: "1px solid var(--ps-danger)",
                background: "color-mix(in srgb, var(--ps-danger) 14%, transparent)",
                color: "var(--ps-danger)",
                fontSize: 13,
                fontWeight: 500,
              }}
            >
              <span>{error}</span>
            </div>
          )}

          {isFirstInstall ? (
            <form
              key="setup-form"
              onSubmit={(e) => void handleSetupSubmit(e)}
              style={{ display: "flex", flexDirection: "column", gap: 4 }}
            >
              <div className="ps-field">
                <label className="ps-field-label" htmlFor="ps-setup-name">
                  Administrator Display Name
                </label>
                <input
                  id="ps-setup-name"
                  name="displayName"
                  type="text"
                  className="ps-input"
                  placeholder="e.g. Schwitzz"
                  autoComplete="off"
                  value={displayName}
                  onChange={(e) => setDisplayName(String(e.target?.value ?? ""))}
                  required
                />
              </div>

              <div className="ps-field">
                <label className="ps-field-label" htmlFor="ps-setup-email">
                  Administrator Email
                </label>
                <input
                  id="ps-setup-email"
                  name="email"
                  type="email"
                  className="ps-input"
                  placeholder="you@example.com"
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(String(e.target?.value ?? ""))}
                  required
                />
              </div>

              <div className="ps-field">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <label className="ps-field-label" htmlFor="ps-setup-pw">
                    Master Password (min 8 chars)
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    style={{
                      border: "none",
                      background: "transparent",
                      color: "var(--ps-accent)",
                      fontSize: 11.5,
                      cursor: "pointer",
                      padding: 0,
                    }}
                  >
                    <span>{showPassword ? "Hide" : "Show"}</span>
                  </button>
                </div>
                <input
                  id="ps-setup-pw"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  className="ps-input"
                  placeholder="Create a strong password…"
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(String(e.target?.value ?? ""))}
                  required
                />
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 4 }}>
                  <div style={{ display: "flex", gap: 4, flex: 1, marginRight: 10 }}>
                    {[1, 2, 3, 4].map((step) => (
                      <div
                        key={step}
                        style={{
                          flex: 1,
                          height: 4,
                          borderRadius: 2,
                          background:
                            strength.score >= step ? strength.color : "var(--ps-border)",
                          transition: "background 0.15s",
                        }}
                      />
                    ))}
                  </div>
                  <span style={{ fontSize: 11.5, color: strength.color, fontWeight: 600 }}>
                    {strength.label}
                  </span>
                </div>
              </div>

              <div className="ps-field">
                <label className="ps-field-label" htmlFor="ps-setup-confirm-pw">
                  Confirm Master Password
                </label>
                <input
                  id="ps-setup-confirm-pw"
                  name="confirmPassword"
                  type={showPassword ? "text" : "password"}
                  className="ps-input"
                  placeholder="Re-enter password…"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(String(e.target?.value ?? ""))}
                  required
                />
              </div>

              <div style={{ marginTop: 8 }}>
                <Button
                  type="submit"
                  variant="primary"
                  disabled={submitting}
                  style={{ width: "100%", padding: "10px 16px", fontWeight: 600 }}
                >
                  <span>{submitting ? "Encrypting & Creating Admin…" : "Create Administrator Account"}</span>
                </Button>
              </div>
            </form>
          ) : (
            <form
              key="login-form"
              onSubmit={(e) => void handleLoginSubmit(e)}
              style={{ display: "flex", flexDirection: "column", gap: 4 }}
            >
              <div className="ps-field">
                <label className="ps-field-label" htmlFor="ps-login-email">
                  Email Address
                </label>
                <input
                  id="ps-login-email"
                  name="email"
                  type="email"
                  className="ps-input"
                  placeholder="you@example.com"
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(String(e.target?.value ?? ""))}
                  required
                />
              </div>

              <div className="ps-field">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <label className="ps-field-label" htmlFor="ps-login-pw">
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    style={{
                      border: "none",
                      background: "transparent",
                      color: "var(--ps-accent)",
                      fontSize: 11.5,
                      cursor: "pointer",
                      padding: 0,
                    }}
                  >
                    <span>{showPassword ? "Hide" : "Show"}</span>
                  </button>
                </div>
                <input
                  id="ps-login-pw"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  className="ps-input"
                  placeholder="Enter your password…"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(String(e.target?.value ?? ""))}
                  required
                />
              </div>

              <div style={{ marginTop: 8 }}>
                <Button
                  type="submit"
                  variant="primary"
                  disabled={submitting}
                  style={{ width: "100%", padding: "10px 16px", fontWeight: 600 }}
                >
                  <span>{submitting ? "Signing in…" : "Sign In"}</span>
                </Button>
              </div>

              {oidc.enabled && (
                <>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 10,
                      margin: "12px 0 8px",
                      fontSize: 11.5,
                      color: "var(--ps-text-muted)",
                    }}
                  >
                    <div style={{ flex: 1, height: 1, background: "var(--ps-border)" }} />
                    <span>or continue with SSO</span>
                    <div style={{ flex: 1, height: 1, background: "var(--ps-border)" }} />
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    style={{ width: "100%", padding: "10px 16px", fontWeight: 600 }}
                    onClick={() => {
                      window.location.href = "/api/auth/oidc/start";
                    }}
                  >
                    <span>{`🔐 Sign in with ${oidc.displayName}`}</span>
                  </Button>
                </>
              )}
            </form>
          )}

          <div
            style={{
              marginTop: 18,
              paddingTop: 12,
              borderTop: "1px solid var(--ps-border)",
              display: "flex",
              justifyContent: "space-between",
              fontSize: 11,
              color: "var(--ps-text-muted)",
            }}
          >
            <span>Argon2id (64 MiB) · SHA-256 Session</span>
            <span>HttpOnly · SameSite=Lax</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <AuthContext.Provider value={{ user, logout, refreshAuth }}>
      {children}
    </AuthContext.Provider>
  );
}
