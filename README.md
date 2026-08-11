# Loom Studio

Visual frontend for **[Weavatrix Loom](https://github.com/sergii-ziborov/weavatrix-loom)** —
design typed capability graphs, swap implementations, run the playground, propose
GraphPatch (rule or intent), inspect Forge inventory, and export Rust via the Loom HTTP API.

> **Status:** public **v0.1 pilot UI** for the JSON pipeline vertical slice.

## Requirements

- Node 20+
- A running Loom server from [`weavatrix-loom`](https://github.com/sergii-ziborov/weavatrix-loom):

```bash
cd ../weavatrix-loom
# optional for LLM intent only:
# $env:XAI_API_KEY = "xai-..."   # Windows PowerShell — never commit this
cargo run -p loom-server
# listens on http://127.0.0.1:43917
```

**API keys:** Studio never stores or ships `XAI_API_KEY`. Optional LLM GraphPatch uses
the key only on **loom-server**. All core features (run, validate, export, library,
Forge inventory, heuristic intents) work **without** any cloud key.

## Develop

```bash
npm install
npm run dev
# http://127.0.0.1:5173  (proxies /api and /health → loom-server)
```

## CI

GitHub Actions (`.github/workflows/ci.yml`) runs `npm ci`, `npm run build` (tsc + vite), and `npm test` on push/PR.

```bash
npm run build
npm test
```

## What this UI does

| Area | Behavior |
| --- | --- |
| **Library** | Search registry; click for details; **Add** or **drag** to canvas |
| **Canvas** | Typed WVX graph; ports, edges, drop-from-library |
| **Inspector** | Contract, multi-impl picker + **Run** per impl, config JSON |
| **Run** | Playground execute + per-node trace (Ctrl+Enter) |
| **Validate** | Structural/type validation via the server |
| **Export** | Generated Rust sources (Code mode) |
| **Propose patch** | Relative pilot GraphPatch |
| **Propose intent** | Heuristic / optional LLM → GraphPatch ops only (Accept/Reject) |
| **Forge** | Static crate inventory + public API extract (path on server host) |

The Studio does **not** own semantic truth. Validation, run, registry, export, and
patches are performed by `loom-server` / `wvx-command-bus`.

### Canvas tips

- **Green ports** = outputs, **blue ports** = inputs
- Click output → input to bind; **Esc** cancels connect
- Output port also filters Library by compatible input type
- **Double-click** an edge (or Delete) to remove a binding
- **Auto-layout** arranges the graph left-to-right from bindings

### Save / restore

- **Autosave** to `localStorage` after edits (positions, bindings, impls, config)
- **Save** / **Ctrl+S** — force write
- **Download .wvx.json** / **Open…** — file import/export
- **Clear local** — drop browser save
- Chip **saved** / **unsaved** in the header

## Project layout

```text
src/
  api/          # HTTP client to loom-server
  components/   # canvas, library, inspector, forge, shell
  model/        # pure graph helpers
  fixtures/     # pilot JSON pipeline
```

## Related

- Platform / CLI / docs: [weavatrix-loom](https://github.com/sergii-ziborov/weavatrix-loom)

## License

MIT OR Apache-2.0 (same as Weavatrix Loom).
