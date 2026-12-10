/**
 * Host-proxy routing decisions shared by the AI sidebar and the settings store.
 *
 * When the PubScript web app is loaded from a remote origin (e.g. behind a
 * reverse proxy such as Nginx Proxy Manager) but the AI provider runs on the
 * host machine (localhost / LAN / Tailscale), the browser cannot reach the
 * provider directly. These helpers decide when AI traffic must be routed
 * through the host server's streaming proxy (`/api/ai/chat/stream`,
 * `/api/ai/ws`, `/api/ai/models`) instead of a direct browser→provider fetch.
 */

/** True for loopback hostnames that only resolve on the machine itself. */
export function isLocalHostname(host: string): boolean {
  const h = host.trim().toLowerCase();
  return !h || h === "localhost" || h === "127.0.0.1" || h === "::1" || h === "[::1]";
}

/**
 * True for loopback, RFC1918 private ranges, link-local, CGNAT (Tailscale),
 * and common home-network suffixes (.local/.lan/.home.arpa/.internal). These
 * are unreachable from a remote browser, so the host server must proxy them.
 */
export function isPrivateOrLocalProviderHost(hostname: string): boolean {
  const h = hostname.trim().toLowerCase().replace(/^\[(.*)\]$/, "$1");
  if (!h) return true;
  if (
    h === "localhost" ||
    h === "::1" ||
    h === "0.0.0.0" ||
    h.endsWith(".local") ||
    h.endsWith(".lan") ||
    h.endsWith(".home.arpa") ||
    h.endsWith(".internal")
  ) {
    return true;
  }
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (v4) {
    const a = Number(v4[1]);
    const b = Number(v4[2]);
    return (
      a === 0 || // 0.0.0.0/8 ("this network")
      a === 127 || // loopback
      a === 10 || // 10.0.0.0/8
      (a === 192 && b === 168) || // 192.168.0.0/16
      (a === 172 && b >= 16 && b <= 31) || // 172.16.0.0/12
      (a === 169 && b === 254) || // link-local
      (a === 100 && b >= 64 && b <= 127) // CGNAT 100.64.0.0/10 (Tailscale)
    );
  }
  // IPv6 unique-local (fc00::/7) and link-local (fe80::/10)
  return /^f[cd]/.test(h) || /^fe[89ab]/.test(h);
}

/**
 * Decide whether a provider's `baseUrl` must be reached through the host
 * server's streaming proxy rather than directly from the browser.
 *
 * - A page served from localhost keeps using the direct path (fastest).
 * - From a remote origin, any loopback / private / LAN provider — or any
 *   plain-`http` provider on an `https` page (mixed content) — must be proxied.
 *
 * `context` overrides the page origin for testing; when omitted the current
 * `window.location` is used (and the result is `false` during SSR).
 */
export function shouldPreferHostProxy(
  baseUrl: string,
  context?: { pageHost?: string; pageProtocol?: string },
): boolean {
  const pageHost =
    context?.pageHost ??
    (typeof window !== "undefined" ? window.location.hostname : undefined);
  const pageProtocol =
    context?.pageProtocol ??
    (typeof window !== "undefined" ? window.location.protocol : undefined);
  if (pageHost === undefined) return false;
  if (isLocalHostname(pageHost)) {
    return false;
  }
  try {
    const parsed = new URL(baseUrl);
    if (isLocalHostname(parsed.hostname) || isPrivateOrLocalProviderHost(parsed.hostname)) {
      return true;
    }
    if (pageProtocol === "https:" && parsed.protocol === "http:") {
      return true;
    }
  } catch {
    /* ignore invalid url */
  }
  return false;
}