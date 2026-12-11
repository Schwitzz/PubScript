<p align="center">
  <img src="apps/web/public/logo-lockup.svg" alt="PubScript" width="168">
</p>

<h1 align="center">PubScript</h1>

<p align="center">
  <strong>A self-hostable, multi-user writing studio for novelists — with an AI that assists and edits first, and only co-authors when you ask it to.</strong>
</p>

<p align="center">
  <a href="https://github.com/Schwitzz/PubScript/releases"><img src="https://img.shields.io/badge/version-0.3.2-c9a23a?style=flat-square" alt="Version"></a>
  <img src="https://img.shields.io/badge/license-GPL--3.0-blue?style=flat-square" alt="License: GPL-3.0">
  <img src="https://img.shields.io/badge/web_%2B_desktop_%2B_docker-one_codebase-0f3d3e?style=flat-square" alt="Web + Desktop + Docker">
  <img src="https://img.shields.io/badge/AI-local_first-7c5cff?style=flat-square" alt="Local-first AI">
</p>

<p align="center">
  <img src="docs/screenshots/writing-studio.png" alt="PubScript Writing Studio — manuscript editor with formatting ribbon, chapter sidebar, and revision history" width="900">
</p>

---

## Why PubScript

Most writing tools treat AI as a chatbot bolted onto the side, or as a ghostwriter that rewrites your voice out of the page. **PubScript takes the opposite stance: the AI enters as an assistant and an editor — it proposes, you dispose.** Every suggestion is anchored to the exact phrase it revises, and nothing touches your manuscript until you accept it.

When you *do* want a writing partner, **Co-Authoring is a role you switch on, not a default imposed on you.** The same studio that hosts a meticulous line editor also hosts a collaborative Co-Author agent with extended thinking, full manuscript context, and a higher creative temperature — available whenever you wish, dismissible whenever you don't.

And it's yours: **one codebase runs as a native Linux desktop app, a web app, and a self-hosted server** that syncs and shares changes in real time across a whole team of authors. No SaaS, no billing, no telemetry — your manuscript, your machine, your rules.

---

## 🤖 AI, Assistant & Editor First

PubScript's AI is built around a single methodology: **the author decides, the AI suggests.**

- **Text-anchored suggestions, never walls of text.** Suggestions peg directly to verbatim phrases, clauses, and sentences in your manuscript. Stepping through them highlights the exact span in the editor — `Accept` applies the edit in place and advances, `Deny` dismisses it, `Copy to Note` parks it for later. Your prose is never rewritten behind your back.
- **Editor-first by default.** The built-in **Editor** agent tightens prose at the phrase level — filter words, weak verbs, dialogue tags, sentence rhythm — while verifying consistency against your character and world sheets and preserving your voice.
- **Co-Authoring on your terms.** The **Co-Author** agent is an opt-in collaborative partner: it brainstorms plot turns, proposes surgical revisions in your established voice, and expands world lore as granular, adoptable suggestions — with a 64k context window and extended thinking enabled. Use it as much or as little as you like.
- **A full cast of role agents**, each with its own system prompt, temperature, context window, max tokens, and thinking controls:

| Agent | Role in your studio |
|---|---|
| **Editor** | Line-level prose tightening, consistency checks, voice preservation |
| **Reader** | An honest first-time reader: where attention drifted, what confused, what paid off |
| **Publisher** | Commercial hook, genre pacing, comps, blurb angles, structural stakes |
| **Co-Author** | Opt-in collaborative partner: plot turns, voice-matched revisions, lore expansion |
| **Auto-Entity** | Scans the manuscript and proposes structured character / place / item / beat entries |
| **Custom** | Write your own agent prompt and parameters |

- **Local-first, cloud-optional.** First-class support for **Ollama**, **llama.cpp**, **LM Studio**, and any OpenAI-compatible endpoint — alongside **OpenAI**, **Anthropic**, **Google Gemini**, and **OpenRouter**. Your draft can stay on your hardware.
- **Live telemetry, no surprises.** Context usage and throughput (`t/s`) are always visible; the sidebar is resizable and snaps to a comfortable default.

### 📖 An editor that has read the craft

Behind every suggestion sits PubScript's **internal craft RAG**: a curated, built-in library of 45+ open writing-craft resources — Brandon Sanderson's BYU lecture series, promise-progress-payoff plot theory, dialogue and POV guides — retrieved **locally with BM25** (no embedding model, no cloud round-trip) against your query and boosted by the active agent's role. Ask the Editor about filter words or showing-vs-telling and it answers from verified craft knowledge, not vibes — and your questions never leave the machine to find the answer.

<p align="center">
  <img src="docs/screenshots/ai-craft-rag.png" alt="PubScript Editor agent answering a craft question about filter words and showing-vs-telling, with text-anchored suggestions highlighted in the manuscript and Craft Resources cards retrieved by the local RAG" width="900">
</p>

### 👁️ Vision — show your AI who your characters are

Attach, paste, or drop reference images straight into the AI sidebar — character sketches, mood boards, location photos — and **guide your writing journey with visual instruction**: have the AI describe a character from a sketch, ground a scene in a real place, or translate a mood board into prose in your voice. Images are resized and compressed client-side so payloads stay compact, with a per-provider vision toggle and native **mmproj** support for local llama.cpp models — your reference art stays as local as your draft.

<p align="center">
  <img src="docs/screenshots/ai-vision.png" alt="PubScript AI sidebar with an attached reference photo of a cat; the Editor agent describes the character from the image — appearance, markings, and pale blue eyes" width="900">
</p>

<p align="center">
  <img src="docs/screenshots/ai-sidebar.png" alt="PubScript AI sidebar docked beside the manuscript, with Editor agent role, provider and model selectors, and Chat / Suggestions / Notes tabs" width="900">
</p>

<p align="center">
  <img src="docs/screenshots/ai-studio.png" alt="PubScript AI Studio full-page view with provider, model, and agent role controls" width="900">
</p>

---

## ✍️ The Writing Studio

A rich-text manuscript editor powered by TipTap 3 with an OnlyOffice/Word-inspired formatting ribbon, built for long-form fiction:

- **34 curated typography options** across serif, display, sans-serif, and monospace families, with adjustable font size, line spacing, column measure, and first-line indentation.
- **Autosave & revision history** — continuous background saves with per-chapter snapshots (`rev #1`, `rev #2`, …) and one-click restore from the sidebar.
- **Offline spell & grammar checking** — Hunspell WebAssembly + built-in prose style checks with inline squiggles and instant replacement popovers. No cloud round-trip, ever.
- **Focus Mode** (`F2`), scene breaks, footnotes, `@` character mentions, line numbers, and a distraction-free writing surface.

---

## 📚 The Story Engine

Your manuscript doesn't live alone. Characters, places, plot, and timeline are first-class citizens that the AI reads and the editor cross-references:

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/characters.png" alt="Entities directory with people, places, and world items as searchable cards"></td>
    <td width="50%"><img src="docs/screenshots/plot.png" alt="Plot board with ten beats across three acts as draggable cards"></td>
  </tr>
  <tr>
    <td align="center"><em>Entities — people, places &amp; world, notes, and a consistency view with automatic backlinks</em></td>
    <td align="center"><em>Plot — Save the Cat!, Three-Act, Seven-Point, or custom beat structures</em></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/whiteboard.png" alt="ReactFlow whiteboard canvas with connected story beat nodes"></td>
    <td><img src="docs/screenshots/timeline.png" alt="Timeline view listing story beats in reading order, grouped by act"></td>
  </tr>
  <tr>
    <td align="center"><em>Whiteboard — drag-and-drop beat cards and a node canvas for mapping chapters, characters, and lore</em></td>
    <td align="center"><em>Timeline — every beat in reading order, filterable by chapter and character</em></td>
  </tr>
</table>

A **guided Story Structure Wizard** seeds new projects with Save the Cat! (15 beats), Three-Act, Seven-Point, or Custom/Discovery templates, and the **Auto-Entity** agent keeps your lore up to date as the draft evolves.

---

## 🚀 One Codebase, Three Ways to Run

### 🖥️ Desktop — native Linux app

The same studio as a native GTK/WebKit desktop application. One `.deb`, installed with `apt`, data lives in `~/.local/share/pubscript/`. Works fully offline with local AI.

### 🌐 Web app

The identical application in your browser — responsive down to tablet and phone for reading and light edits.

### 🐳 Self-hosted server — built for teams

A single container serves the production web app, the Fastify REST + WebSocket API, and persists everything to one SQLite file. **Set up is one command**, and from there it's a real team workspace:

- **Multi-user accounts & roles** — `Author` and `Admin` roles, account enable/disable, instance statistics, and a filterable audit log, all managed from the built-in Admin console.
- **Real-time sync & sharing** — projects are shared per-user with **read** or **edit** permissions, and the server relays every **autosave** and **presence** event over WebSocket to every teammate connected to the project, so changes and presence propagate across the team in real time.
- **Private by construction** — no SaaS, no billing layer, no telemetry. Backups are one file.

<p align="center">
  <img src="docs/screenshots/admin.png" alt="PubScript Admin console showing instance statistics and a three-user team with roles and audit log" width="900">
</p>

<p align="center">
  <img src="docs/screenshots/projects.png" alt="PubScript Projects view with manuscript cards, import, and new-project actions" width="900">
</p>

<p align="center">
  <img src="docs/screenshots/login.png" alt="PubScript sign-in screen with Argon2id-hashed credentials and secure session cookies" width="640">
</p>

---

## 📦 Installation

### Option 1 — Linux Desktop (`.deb` · Ubuntu / Debian / Linux Mint)

Download `pubscript_0.3.2_amd64.deb` from the [Releases](https://github.com/Schwitzz/PubScript/releases) page (or build it from source with `pnpm package:deb`), then:

```bash
# Install with apt (resolves missing system dependencies automatically)
sudo apt install ./pubscript_0.3.2_amd64.deb

# Or directly with dpkg
sudo dpkg -i pubscript_0.3.2_amd64.deb
```

Launch **PubScript** from your application menu, or:

```bash
pubscript
```

- **Data directory**: `~/.local/share/pubscript/` (`pubscript.sqlite` + persistent WebKit storage)
- **Uninstall**: `sudo apt remove pubscript`

### Option 2 — Self-Hosted Docker Deployment *(recommended for web & teams)*

```bash
git clone https://github.com/Schwitzz/PubScript.git
cd PubScript
docker compose -f docker/compose.yaml up -d --build
```

- **Web app & API**: `http://localhost:8080`
- **Health check**: `curl http://localhost:8080/api/health`
- **Persistent data**: `./data/pubscript.sqlite` on the host

| Variable | Default | Description |
|---|---|---|
| `PORT` | `8080` | HTTP port inside the container |
| `PUBSCRIPT_DB` | `/app/data/pubscript.sqlite` | Path to the SQLite database file |
| `PUBSCRIPT_ADMIN_EMAIL` | `admin@pubscript.local` | Bootstrap administrator email |
| `PUBSCRIPT_ORIGIN` | `http://localhost:8080` | Allowed CORS origin |
| `PUBSCRIPT_TOKEN_TTL` | `2592000` (30 days) | Session token lifetime in seconds |

### Option 3 — Build & Run from Source

**Prerequisites**: Node.js `>= 22`, pnpm `9.15.9` (`corepack enable && corepack prepare pnpm@9.15.9 --activate`), build tools for native bindings (`python3`, `make`, `g++`). Optionally `dpkg-deb`, `gcc`, `pkg-config`, `libgtk-3-dev`, `libwebkit2gtk-4.1-0` for the desktop package.

```bash
git clone https://github.com/Schwitzz/PubScript.git
cd PubScript
pnpm install --frozen-lockfile

# Terminal 1 — Fastify + SQLite API server (:8081)
PORT=8081 PUBSCRIPT_ORIGIN=http://localhost:5173 pnpm --filter @pubscript/server dev

# Terminal 2 — Vite React web app (:5173, proxies /api and /ws to :8081)
pnpm --filter @pubscript/web dev
```

Open **`http://localhost:5173`**. For production:

```bash
pnpm build
PORT=8080 pnpm --filter @pubscript/server start   # serves web bundle + API on :8080
```

Compile the native `.deb` with `pnpm package:deb` → `dist/pubscript_0.3.2_amd64.deb`.

---

## ✅ Verification & Quality Gates

```bash
pnpm typecheck          # Strict TypeScript check across all workspace packages
pnpm test               # Unit & integration test suites across all packages
pnpm contract           # StorageAdapter contract suite (Local + Server parity)
pnpm lint               # ESLint across all packages
pnpm build              # Production bundle build
```

---

## 🗂️ Repository Layout

| Path | Description |
|---|---|
| `apps/web/` | React 19 + Vite application (Writing Studio, AI Sidebar, Entities, Plot, Timeline, Whiteboard, Admin, Settings) |
| `packages/core/` | Shared domain types, ULIDs, token budgeting, backlinks, consistency engine, `StorageAdapter` contract |
| `packages/editor/` | TipTap 3 / ProseMirror schema, formatting extensions, node views, Markdown serializer, Hunspell spell & grammar services |
| `packages/ai/` | AI provider client, SSE streaming, token budget enforcement, session store, suggestion & note builders |
| `packages/exporters/` | Deterministic manuscript exporters (`Markdown`, `HTML`, `EPUB`, `DOCX`, `ODT`, `PDF`) |
| `packages/ui/` | Design tokens, theme engine (`Ink`, `Parchment`, `Nocturne`, `Terminal`), density engine, UI component kit |
| `server/` | Fastify + SQLite multi-tenant API server, authentication, WebSocket sync, and admin routes |
| `desktop/` | Native Linux GTK3 + WebKit2GTK desktop wrapper and `.deb` packager |
| `docker/` | Multi-stage `Dockerfile`, `compose.yaml`, and container entrypoint |
| `docs/` | Architecture & data model documentation, reverse-proxy guide, screenshots |

---

## 📄 Publishing-Grade Export

Deterministic export to **Markdown (`.md`)**, **HTML (`.html`)**, **EPUB 3 (`.epub`)**, **DOCX (`.docx`)**, **ODT (`.odt`)**, and **Print-Ready PDF (`.pdf`)** — from the same manuscript, in one click.

---

## License

Licensed under the **GNU General Public License v3.0** — see [LICENSE](./LICENSE) for details.