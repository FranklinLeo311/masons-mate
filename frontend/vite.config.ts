/* Vite build / dev-server configuration: React + Tailwind plugins, API proxy to the backend (port 8079) and vendor chunking. */
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const backend = env.VITE_API_PROXY || 'http://127.0.0.1:8079'
  return {
    plugins: [react(), tailwindcss()],
    server: { port: 5175, proxy: { '/api': { target: backend, changeOrigin: true } } },
    build: {
      chunkSizeWarningLimit: 1500,
      rollupOptions: {
        output: {
          // long-lived vendor chunks: app deploys don't invalidate the big libraries
          manualChunks(id: string) {
            if (!id.includes('node_modules')) return undefined
            if (/[/\\]node_modules[/\\](three|@react-three)[/\\]/.test(id)) return 'three'
            if (id.includes('recharts') || id.includes('d3-')) return 'charts'
            if (/[/\\]node_modules[/\\](react|react-dom|react-router|react-router-dom|scheduler|@tanstack|axios)[/\\]/.test(id)) return 'vendor'
            return undefined
          },
        },
      },
    },
  }
})
