# Loom Studio

Visual frontend for **[Weavatrix Loom](https://github.com/sergii-ziborov/weavatrix-loom)** —
design typed capability graphs, swap implementations, run the playground, propose
GraphPatch (rule or intent), inspect Forge inventory, and export Rust via the Loom HTTP API.

> **Status:** public **v0.1 pilot UI** for the JSON pipeline vertical slice.

## Screenshot

![Loom Studio — JSON pilot pipeline](docs/images/studio-pilot.png)

*Design mode: capability library (left), typed WVX canvas with roomier auto-layout
and edge port labels, instance inspector with multi-impl Run, run trace + output
(bottom). Modes: Design · Run · Code · Forge.*

## Requirements

- **Node 20+**
- A running Loom server from [`weavatrix-loom`](https://github.com/sergii-ziborov/weavatrix-loom):

```bash
cd ../weavatrix-loom
# optional — only for free-form LLM intent (never commit this):
# $env:XAI_API_KEY = "xai-..."   # Windows PowerShell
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
# http://127.0.0.1:5173  (Vite proxies /api and /health → loom-server)
```

| Command | What |
| --- | --- |
| `npm run dev` | Vite dev server + proxy |
| `npm run build` | `tsc` + production bundle |
| `npm test` | Vitest (types / model helpers) |
| `npm run preview` | Serve the production build |

## CI

GitHub Actions (`.github/workflows/ci.yml`) runs `npm ci`, `npm run build`, and `npm test` on push/PR to `main`.

## What this UI does

| Area | Behavior |
| --- | --- |
| **Library** | Search registry; **click** = details (lifecycle + evidence chips); **Add** or **drag** |
| **Canvas** | Typed WVX graph; ports, edges, **drop-from-library** / **drop-on-edge** insert |
| **Inspector** | Contract, multi-impl picker + **Run** per impl, **Compare all** timings, config JSON |
| **Run** | Playground execute + per-node trace (**Ctrl+Enter**) |
| **Validate** | Structural/type validation via the server |
| **Export (Code)** | Generated Rust sources |
| **Propose patch** | Relative pilot GraphPatch (safe re-apply) |
| **Propose intent** | Heuristic / optional LLM → GraphPatch ops only (Accept / Reject) |
| **Forge** | Thin **semantic ingestion** (ADR-0012): match/draft toward Registry; local inventory/AST is bootstrap until Weavatrix facts; compile adapters = Loom semantic pack, not Realforge; **Gate C** pilot (never admits) |

The Studio does **not** own semantic truth. Validation, run, registry, export, and
patches are performed by `loom-server` / `wvx-command-bus`.

### Canvas tips

- **Green ports** = outputs, **blue ports** = inputs
- Click output → input to bind; **Esc** cancels connect
- Output port also filters Library by compatible input type
- **Drag** a library capability onto the canvas to add a node
- **Drop on an edge** inserts the capability and rewires when types allow (splice)
- **Double-click** an edge (or Delete) to remove a binding
- **Auto-layout** left-to-right with wider layer/row gaps so edge labels (`port → port`) stay readable
- Bottom **splitter** resizes the run-trace / output panel

### Projections (modes)

| Key | Mode | Focus |
| --- | --- | --- |
| **1** | Design | Structure, bind, library, drop-on-edge |
| **2** | Run | Playground, per-node trace, impl compare |
| **3** | Code | Exported Rust sources |
| **4** | Forge | Static crate inventory / extract |

Same WVX project; projections only change which shell is active (not a second backend).

### Save / restore

- **Autosave** to `localStorage` after edits (positions, bindings, impls, config)
- **Save** / **Ctrl+S** — force write
- **Download .wvx.json** / **Open…** — file import/export
- **Clear local** — drop browser save
- Header chip: **saved** / **unsaved**

Empty graphs are not written over a non-empty local save (guards against wipe on bad hydrate).

## Project layout

```text
src/
  api/           # HTTP client → loom-server
  components/    # GraphCanvas, LibraryPanel, Inspector, ForgePanel
  model/         # pure graph helpers, storage, type compatibility
  fixtures/      # pilot JSON pipeline (.wvx.json)
docs/images/     # README screenshots
```

## Related

| Repo | Role |
| --- | --- |
| **[weavatrix-loom](https://github.com/sergii-ziborov/weavatrix-loom)** | Platform, CLI, MCP, HTTP, registry, schemas, ADRs |
| **[loom-studio](https://github.com/sergii-ziborov/loom-studio)** (this) | TypeScript / React Studio UI |

## License

MIT OR Apache-2.0 (same as Weavatrix Loom).
