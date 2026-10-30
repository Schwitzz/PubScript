import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { User } from "@pubscript/core";
import { Badge, Button, Input, toast } from "@pubscript/ui";
import { api } from "../api.js";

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
  if (!pw) return { score: 0, label: "Enter a password", color: "var(--ps-text-muted)" };
  let score = 0;
  if (pw.length >= 8) score += 1;
  if (pw.length >= 12) score += 1;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score += 1;
  if (/\d/.test(pw)) score += 1;
  if (/[^a-zA-Z0-9]/.test(pw)) score += 1;

  if (pw.length < 8) {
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

  const refreshAuth = useCallback(async () => {
    try {
      const status = await api.authStatus();
      setInitialized(status.initialized);
      setAuthenticated(status.authenticated);
      setUser(status.user);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshAuth();
  }, [refreshAuth]);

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
    const cleanName = displayName.trim();
    const cleanEmail = email.trim().toLowerCase();

    if (!cleanName) {
      setError("Please enter an administrator display name.");
      return;
    }
    if (!cleanEmail || !cleanEmail.includes("@")) {
      setError("Please enter a valid administrator email address.");
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters long.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.setupAdmin({
        email: cleanEmail,
        displayName: cleanName,
        password,
      });
      setInitialized(true);
      setAuthenticated(true);
      setUser(res.user);
      setPassword("");
      setConfirmPassword("");
      toast.success(`Welcome, ${res.user.displayName}! Administrator account created.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create administrator account.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) {
      setError("Please enter your email and password.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.login(cleanEmail, password);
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
        Verifying session security…
      </div>
    );
  }

  if (!initialized || !authenticated) {
    const isFirstInstall = !initialized;
    return (
      <div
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
              {isFirstInstall ? "Create Administrator Account" : "Sign in to PubScript"}
            </h1>
            <p style={{ margin: 0, fontSize: 13, color: "var(--ps-text-muted)", lineHeight: 1.45 }}>
              {isFirstInstall
                ? "Welcome to PubScript. Create your initial Administrator account to secure your local studio and self-hosted web access."
                : "Enter your credentials to unlock your manuscripts and studio workspace."}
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
              {error}
            </div>
          )}

          {isFirstInstall ? (
            <form onSubmit={(e) => void handleSetupSubmit(e)} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <Input
                label="Administrator Display Name"
                placeholder="e.g. Schwitzz"
                autoComplete="name"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                required
              />
              <Input
                label="Administrator Email"
                type="email"
                placeholder="you@example.com"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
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
                    {showPassword ? "Hide" : "Show"}
                  </button>
                </div>
                <input
                  id="ps-setup-pw"
                  type={showPassword ? "text" : "password"}
                  className="ps-input"
                  placeholder="Create a strong password…"
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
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

              <Input
                label="Confirm Master Password"
                type={showPassword ? "text" : "password"}
                placeholder="Re-enter password…"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
              />

              <div style={{ marginTop: 8 }}>
                <Button
                  type="submit"
                  variant="primary"
                  disabled={submitting}
                  style={{ width: "100%", padding: "10px 16px", fontWeight: 600 }}
                >
                  {submitting ? "Encrypting & Creating Admin…" : "Create Administrator Account"}
                </Button>
              </div>
            </form>
          ) : (
            <form onSubmit={(e) => void handleLoginSubmit(e)} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <Input
                label="Email Address"
                type="email"
                placeholder="you@example.com"
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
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
                    {showPassword ? "Hide" : "Show"}
                  </button>
                </div>
                <input
                  id="ps-login-pw"
                  type={showPassword ? "text" : "password"}
                  className="ps-input"
                  placeholder="Enter your password…"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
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
                  {submitting ? "Signing in…" : "Sign In"}
                </Button>
              </div>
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
