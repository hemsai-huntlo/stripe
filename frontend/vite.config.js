import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig(({ mode }) => {
  const { VITE_BACKEND_URL } = loadEnv(mode, import.meta.dirname, 'VITE_')

  return {
    plugins: [react(), tailwindcss()],
    server: {
      proxy: {
        // Local AI service (server/index.js)
        '/api/ai': 'http://127.0.0.1:3001',
        // Billing backend. Proxied in development because it only allows requests from port 3000.
        '/api/billing': {
          target: VITE_BACKEND_URL || 'http://localhost:4000',
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api\/billing/, ''),
          // Without this, the balance stream stays open in the browser after the backend stops.
          configure: (proxy) => {
            proxy.on('proxyRes', (proxyRes, req, res) => {
              proxyRes.on('close', () => {
                if (!proxyRes.complete) res.destroy()
              })
            })
          },
        },
      },
    },
  }
})
