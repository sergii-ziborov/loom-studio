import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import type { ProxyOptions } from 'vite'

const loomTarget = process.env.LOOM_API_URL ?? 'http://127.0.0.1:43917'

const loomProxy: ProxyOptions = {
  target: loomTarget,
  changeOrigin: true,
  // When loom-server is down Vite would otherwise log ECONNREFUSED as opaque 500s.
  configure: proxy => {
    proxy.on('error', (err, _req, res) => {
      console.warn(`[loom proxy] ${err.message} (is loom-server running on ${loomTarget}?)`)
      if (res && 'writeHead' in res && typeof res.writeHead === 'function' && !res.headersSent) {
        res.writeHead(502, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({
          ok: false,
          diagnostics: [
            `loom-server unreachable at ${loomTarget}`,
            'Start it: cd weavatrix-loom && cargo run -p loom-server',
          ],
        }))
      }
    })
  },
}

export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': loomProxy,
      '/health': loomProxy,
    },
  },
})
