# Loom Studio

Visual frontend for **[Weavatrix Loom](https://github.com/sergii-ziborov/weavatrix-loom)** —
design typed **capability** graphs, swap implementations, run the playground, propose
GraphPatch, run thin Forge ingestion, and export Rust via the Loom HTTP API.

> **Status:** **v0.2 beta UI + P2 multi-domain** — Domains 1–4 + text pilots,
> Library (capabilities) vs Forge (package ingest), header **admit/truthful** trust
> chips, **About**. Shell only; truth in `loom-server` / command bus.  
> Platform: [beta](https://github.com/sergii-ziborov/weavatrix-loom/blob/main/docs/beta-prototype.md).

## Transport (hard rule)

Studio uses **HTTP → `loom-server` only**. It does **not** speak MCP, does **not**
embed Weavatrix, and does **not** depend on `wvx-mcp`.

| Path | Used by |
| --- | --- |
| HTTP `loom-server` | **This UI** |
| CLI `wvx` | Humans / scripts |
| MCP `wvx-mcp` / Weavatrix MCP | **Coding agents only** (optional; never product wiring) |

## Multi-domain pilots (P2)

Toolbar **Pilot** menu loads fixtures that match `weavatrix-loom` domains:

| Pilot | Family | Notes |
| --- | --- | --- |
| JSON · D1 | `data.json` | parse → path_set → serialize |
| Text | `data.text` | unicode upper → lower |
| Hash · D2 | `data.hash` | SHA-256 multi-impl |
| Compress · D3 | `data.compress` | gzip → gunzip |
| Codec · D4 | `data.codec` | hex → base64 / round-trip |

Header chips (when `loom-server` is up): **admit** (overclaim audit) · **truthful**
(artifact audit). Requires loom-server with P2 routes:
`/registry/truthful`, `/registry/profiles`, `/registry/families`, `/registry/resolve`,
`/pilot/catalog`.

### Inspector · Resolve

Select a node → **Resolve** section:

| Control | Behavior |
| --- | --- |
| Policy **Dev** | Allow candidates; default ranking |
| Policy **Release** | Verified artifact + no candidates (`ResolverPolicy::release`) |
| **Explain resolve** | `POST /api/v1/registry/resolve` — ranked / rejected / explanation |
| **Apply chosen** | Sets instance implementation to resolver winner (no auto-admit) |

Ranked rows are clickable to swap without rewiring edges.

## Library vs packages

| Panel | What it is |
| --- | --- |
| **Library** | Loom **Capability Registry** — drop semantic capabilities |
| **Forge** | Ingest **any crate/workspace path** on the server host → draft implementations |

Library does **not** list all Cargo packages. Path ingest grows the Registry; then
capabilities appear in Library. See About (`?` in the UI).

Loom **Rust library crates** (for Realforge/Cortex) are path-consumable —
[crate-surface](https://github.com/sergii-ziborov/weavatrix-loom/blob/main/docs/crate-surface.md).

## Not a code graph product

The canvas is a **WVX semantic graph** (Capability · Instance · Binding), **not** a
Weavatrix code graph (File · Function · Call · Import).

| Product | Role |
| --- | --- |
| **[Weavatrix](https://github.com/sergii-ziborov/weavatrix)** | Code intelligence — *what exists in source* (agent MCP is separate) |
| **[Weavatrix Loom](https://github.com/sergii-ziborov/weavatrix-loom)** | Semantic composition — *meaning / proof / compose → Rust* |
| **Loom Studio** (this) | UI over Loom (**HTTP only**) |
| **Realforge** | Artifact construction (scaffold / package / deploy) |
| **[FerroSift](https://github.com/sergii-ziborov/ferrosift)** | Transform recipes/ops → optional Loom Implementations |
| **[Cortex Loom](https://github.com/sergii-ziborov/cortex-loom)** | Agent workflow / token economy |

```text
Weavatrix (facts) → Loom (Registry + compose + compile) → Realforge (artifacts)
                         ▲
              FerroSift may back Implementations
```

Normative docs in the platform repo:

- [ADR-0012 — ecosystem boundaries](https://github.com/sergii-ziborov/weavatrix-loom/blob/main/docs/adr/0012-ecosystem-boundaries.md)
- [Ecosystem distribution](https://github.com/sergii-ziborov/weavatrix-loom/blob/main/docs/ecosystem-distribution.md)

## Screenshots (v0.2 beta)

> Captured against live `loom-server` + Studio on the JSON pilot pipeline.
> Refresh: `node scripts/capture-screens.mjs` (requires Edge/Chrome + running stack).

### Design — Library + WVX canvas

![Loom Studio Design — capability library and semantic canvas](docs/images/studio-design.png)

*Modes Design · Run · Code · Forge. Left: **Registry Library** (capabilities, not crates).
Center: typed WVX graph with port labels. Right: inspector.*

### Inspector — swappable implementations

![Instance inspector with implementation swap](docs/images/studio-inspector.png)

*Select a node → contract description, ports, multi-impl picker. Swap backends without
rewiring edges.*

### Run — playground trace

![Run mode with per-node trace and output](docs/images/studio-run.png)

*Playground execution: per-node timings, active impl ids, output panel.*

### Library — capability detail

![Library exclusive capability page with implementations and evidence](docs/images/studio-library.png)

*Double-click a capability: ports, error codes, implementations with lifecycle +
multi-fact evidence (never a single “readiness %”).*

### Forge — package → draft implementations

![Forge wizard: path ingest, inventory, draft, register candidates](docs/images/studio-forge.png)

*Thin semantic ingestion: host path → inventory → match → draft / register candidates.
Never auto-admits. Not a crates dump into Library.*

### About — product map

![About modal: versions, Library vs packages, ecosystem](docs/images/studio-about.png)

*HTTP-only transport, version chips, Library vs packages flow, ecosystem roles.*

Hero alias (same as Design): [`studio-pilot.png`](docs/images/studio-pilot.png).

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
Forge match/draft, heuristic intents) work **without** any cloud key.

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
| **Library** | Registry catalog: **family groups**, kind filter, **Capabilities / Implementations** tabs; click = detail + evidence; **Add** / **drag** |
| **Canvas** | **Semantic** WVX graph — ports, bindings, drop-on-edge (not File/Call nodes) |
| **Inspector** | Contract, multi-impl picker + **Run** per impl, **Compare all** timings |
| **Run** | Playground + per-node trace (**Ctrl+Enter**) |
| **Validate** | Structural/type validation via the server |
| **Export (Code)** | Loom **semantic compiler** output (ordinary Rust) |
| **Propose patch** | Relative pilot GraphPatch |
| **Propose intent** | Heuristic / optional LLM → GraphPatch ops only (Accept / Reject) |
| **Forge** | Thin **semantic ingestion** ([ADR-0012](https://github.com/sergii-ziborov/weavatrix-loom/blob/main/docs/adr/0012-ecosystem-boundaries.md)): match/draft toward Registry; local inventory/AST = bootstrap until Weavatrix facts; compile = semantic adapter pack (not Realforge); Gate C pilot; **never admits** |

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
| **3** | Code | Exported Rust (Loom compiler) |
| **4** | Forge | Thin ingestion: match / draft / compile / Gate C |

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
| **[weavatrix-loom](https://github.com/sergii-ziborov/weavatrix-loom)** | Platform, CLI, MCP, HTTP, **Registry**, compiler, ADRs |
| **[loom-studio](https://github.com/sergii-ziborov/loom-studio)** (this) | TypeScript / React Studio UI |
| **[weavatrix](https://github.com/sergii-ziborov/weavatrix)** | Code intelligence (facts Loom should consume) |
| **[ferrosift](https://github.com/sergii-ziborov/ferrosift)** | Transform ops/recipes → optional Implementations |
| **[cortex-loom](https://github.com/sergii-ziborov/cortex-loom)** | Agent process / context |

## License

MIT OR Apache-2.0 (same as Weavatrix Loom).
