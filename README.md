# Loom Studio

Visual frontend for **Weavatrix Loom** — design typed capability graphs, swap
implementations, run the playground, and export Rust via the Loom HTTP API.

> **Status:** `0.1` pilot UI for the JSON pipeline vertical slice.

## Requirements

- Node 20+
- A running Loom server (from `weavatrix-loom`):

```bash
cd ../weavatrix-loom
cargo run -p loom-server
# listens on http://127.0.0.1:43917
```

## Develop

```bash
npm install
npm run dev
# http://127.0.0.1:5173  (proxies /api → loom-server)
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
| **Library** | Search registry capabilities; add instances to the canvas |
| **Canvas** | Typed WVX graph (instances + bindings); drag nodes |
| **Inspector** | Contract, implementation picker, config JSON |
| **Run** | Playground execute + per-node trace |
| **Validate** | Structural/type validation via the server |
| **Export** | Download generated Rust package sources (in-memory export) |

The Studio does **not** own semantic truth. Validation, run, registry, and export
are performed by `loom-server` / `wvx-command-bus`.

### Canvas tips

- **Green ports** = outputs, **blue ports** = inputs
- Click output → input to bind; **Esc** cancels connect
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
  components/   # shell, canvas, library, inspector, run panel
  model/        # pure graph helpers
  fixtures/     # pilot JSON pipeline
```

## License

MIT OR Apache-2.0 (same as Weavatrix Loom).
