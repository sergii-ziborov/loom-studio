import type { ReactNode } from 'react'

export const STUDIO_VERSION = '0.2.0-beta.2'
export const STUDIO_CHANNEL = 'beta'

interface Props {
  open: boolean
  onClose: () => void
  serverOk: boolean | null
  protocolVersion?: string | null
}

function Row({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div className="about-row">
      <dt>{k}</dt>
      <dd>{v}</dd>
    </div>
  )
}

export function AboutModal({ open, onClose, serverOk, protocolVersion }: Props) {
  if (!open) return null

  const serverLabel =
    serverOk === null ? 'checking…' : serverOk ? 'connected' : 'offline'

  return (
    <div
      className="about-backdrop"
      role="presentation"
      onClick={e => {
        if (e.target === e.currentTarget) onClose()
      }}
      onKeyDown={e => {
        if (e.key === 'Escape') onClose()
      }}
    >
      <div
        className="about-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="about-title"
      >
        <header className="about-head">
          <div>
            <p className="about-kicker">Weavatrix Loom · {STUDIO_CHANNEL}</p>
            <h2 id="about-title">Loom Studio</h2>
            <p className="muted about-lead">
              Visual shell for semantic composition — capabilities, proven implementations,
              and ordinary Rust export. Not a code graph browser.
            </p>
          </div>
          <button type="button" className="btn" onClick={onClose} aria-label="Close about">
            ×
          </button>
        </header>

        <div className="about-body">
          <section>
            <h3>Versions</h3>
            <dl className="about-dl">
              <Row k="Studio" v={<code>{STUDIO_VERSION}</code>} />
              <Row k="Channel" v={<span className="chip warn">beta</span>} />
              <Row
                k="loom-server"
                v={
                  <span className={serverOk ? 'ok' : serverOk === false ? 'danger' : 'muted'}>
                    {serverLabel}
                    {protocolVersion ? ` · protocol ${protocolVersion}` : ''}
                  </span>
                }
              />
              <Row k="Transport" v="HTTP only (no product MCP)" />
            </dl>
          </section>

          <section>
            <h3>What you compose</h3>
            <ul className="about-list">
              <li>
                <strong>Library</strong> — Loom <em>Capability Registry</em> (what to do).
                Drop capabilities on the canvas; pick implementations in the inspector.
              </li>
              <li>
                <strong>Canvas</strong> — WVX semantic graph (instances + typed bindings), not
                File/Function/Call nodes.
              </li>
              <li>
                <strong>Forge</strong> — ingest a <em>Cargo crate or workspace path</em> on the
                server host: inventory → match → draft implementations. Never auto-admits.
              </li>
              <li>
                <strong>Run / Code</strong> — playground trace and semantic export to ordinary Rust.
              </li>
            </ul>
          </section>

          <section>
            <h3>Library vs packages</h3>
            <p className="muted about-p">
              Library does <strong>not</strong> list every Cargo package. Crates enter via Forge
              (path / workspace). After match/draft and policy, implementations appear under
              capabilities in the Registry — then in Library.
            </p>
            <pre className="about-flow">{`Cargo path / workspace
        │
        ▼
   Forge (inventory · match · draft)
        │
        ▼
   Registry Implementation
        │
        ▼
   Library → canvas`}</pre>
          </section>

          <section>
            <h3>Ecosystem</h3>
            <ul className="about-list">
              <li>
                <strong>Weavatrix</strong> — code facts (UNDERSTAND). Not embedded in Studio.
              </li>
              <li>
                <strong>Weavatrix Loom</strong> — Registry, GraphPatch, semantic compile (this backend).
              </li>
              <li>
                <strong>Realforge</strong> — package / deploy (construct); may call Loom compile.
              </li>
              <li>
                <strong>FerroSift</strong> — transform recipes → optional Implementations.
              </li>
              <li>
                <strong>Cortex</strong> — agent workflow; not IR authority.
              </li>
            </ul>
          </section>

          <section>
            <h3>Keyboard</h3>
            <dl className="about-dl">
              <Row k="1–4" v="Design · Run · Code · Forge" />
              <Row k="Ctrl+Enter" v="Run playground" />
              <Row k="Ctrl+S" v="Save project locally" />
              <Row k="Esc" v="Cancel connect / close dialogs" />
              <Row k="?" v="Open this About" />
            </dl>
          </section>

          <section>
            <h3>Local start</h3>
            <pre className="about-flow">{`# API
cd weavatrix-loom
powershell -File ./scripts/dev-server.ps1

# UI
cd loom-studio
npm run dev
# http://127.0.0.1:5173`}</pre>
          </section>

          <p className="muted about-foot">
            Author: Sergii Ziborov · MIT OR Apache-2.0 ·{' '}
            <a href="https://weavatrix.com" target="_blank" rel="noreferrer">
              weavatrix.com
            </a>
            {' · '}
            beta = working vertical + clearer product boundaries; not production trust store.
          </p>
        </div>

        <footer className="about-foot-bar">
          <button type="button" className="btn primary" onClick={onClose}>
            Close
          </button>
        </footer>
      </div>
    </div>
  )
}
