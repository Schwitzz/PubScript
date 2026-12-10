# Running PubScript behind a reverse proxy

PubScript's AI Studio streams model output (thinking + prose) from the **host
server** to your browser. When you access PubScript through a reverse proxy
(e.g. **Nginx Proxy Manager**, Caddy, Traefik, Cloudflare) instead of directly
from `http://localhost:8080`, two things can break streaming:

1. **The browser can't reach a local/LAN model.** If your AI provider points at
   `localhost`, a LAN IP (`10.x`, `192.168.x`, `172.16–31.x`), a Tailscale
   address (`100.64–127.x`), or a `.local`/`.lan` hostname, that endpoint only
   exists on the host machine. PubScript now detects this and routes AI traffic
   through the host server automatically — no action needed.
2. **The proxy buffers or times out the stream.** Nginx-based proxies buffer
   responses by default, so tokens arrive in large delayed bursts (or not at
   all) instead of live.

PubScript ships **two host-proxy transports** so streaming works regardless:

- **WebSocket** (`/api/ai/ws`) — tried first. Proxy frames pass through
  buffering untouched, so this is the most reliable transport.
- **SSE** (`/api/ai/chat/stream`) — automatic fallback if the WebSocket can't
  connect. The server flushes headers immediately, disables compression, and
  sends keepalive bytes to defeat buffering.

The client tries WebSocket first and **falls back to SSE automatically**, so
streaming works even with zero proxy configuration. The steps below make the
faster SSE path work too and remove the 60s idle-timeout ceiling.

---

## Nginx Proxy Manager (recommended setup)

### 1. Enable Websockets Support (required)

This is the single most important setting — it lets the WebSocket transport
(`/api/ai/ws`) through.

- **Host Manager → Proxy Hosts → _your host_ → Edit → Details tab**
- Turn **ON** `Websockets Support`.
- Save.

NPM then adds the `Upgrade`/`Connection` headers and uses HTTP/1.1 for the
upstream, which WebSocket streaming requires.

### 2. (Optional but recommended) Disable buffering for the SSE path

The WebSocket transport already works with just step 1. To also make the SSE
fallback stream live (and avoid the default 60s `proxy_read_timeout` cutting
off long generations), add a custom location block.

- **Host Manager → Proxy Hosts → _your host_ → Edit → Advanced tab**
- In **Custom Nginx Configuration**, add:

```nginx
# Live AI streaming over SSE — bypass proxy buffering and idle timeouts.
location /api/ai/chat/stream {
    proxy_pass $forward_scheme://$server:$port;
    proxy_http_version 1.1;
    proxy_buffering off;
    proxy_cache off;
    proxy_read_timeout 3600s;
    proxy_send_timeout 3600s;
    chunked_transfer_encoding on;
}
```

- Save. NPM reloads nginx.

> The server already sends `X-Accel-Buffering: no`, `Content-Encoding:
> identity`, and a 2 KB initial flush, so many proxies stream correctly even
> without this block. The explicit `location` above is the belt-and-braces
> version that also raises the read timeout.

### 3. Cloudflare note

If the hostname is proxied through **Cloudflare** (orange cloud):

- Cloudflare **buffers SSE** and caps responses at ~100s, so the SSE path is
  unreliable through it. The **WebSocket transport still works** through
  Cloudflare, so leave the cloud **orange** if you need the proxy/WAF — the
  client will use WebSocket.
- For the lowest latency, set the record to **DNS only (grey cloud)** and let
  NPM terminate TLS; then both transports work directly.

---

## Other reverse proxies

| Proxy | What to do |
|---|---|
| **Caddy** | Nothing — `reverse_proxy` streams and upgrades WebSockets by default. |
| **Traefik** | Nothing for WebSocket; for SSE set `buffers` middleware off or rely on the server's `X-Accel-Buffering`. |
| **Apache** | `ProxyPass`/`ProxyPassReverse` + `Upgrade` headers; WebSocket works out of the box on 2.4.47+. |
| **HAProxy** | Add `timeout tunnel 3600s` and ensure `option http-server-close` is not buffering; WebSocket needs `timeout client`/`server` raised. |

---

## Verifying it works

1. Open PubScript through your proxied URL (e.g. `https://write.abkc.xyz`).
2. Open **AI Studio** and send a prompt to a provider hosted on the host
   machine.
3. You should see the status line change to **"Connecting to … via host…"**,
   then the collapsible **thought process** fill in live, then the reply stream
   in token by token.
4. If the WebSocket transport is unavailable, the status briefly shows the SSE
   path and streaming still works.

### Troubleshooting

- **"Streaming via host server…" then nothing:** the proxy is still buffering.
  Enable **Websockets Support** (step 1) and/or add the SSE `location` block
  (step 2).
- **Stream stops after ~60s:** the proxy's read timeout is too low. Raise
  `proxy_read_timeout` (step 2) or the equivalent on your proxy.
- **Model list empty in Settings:** the provider is on the host/LAN; PubScript
  queries it through `/api/ai/models` automatically. Confirm the host server can
  reach the provider's `baseUrl`.