import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

/** Content-Security-Policy for the static build (hosts such as GitHub Pages cannot set headers). */
function csp(apiUrl: string): Plugin {
  const policy = [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval' blob: https://cdn.jsdelivr.net",
    `connect-src 'self' data: blob: ${new URL(apiUrl).origin} https://huggingface.co https://*.huggingface.co https://*.hf.co https://cdn.jsdelivr.net`,
    "worker-src 'self' blob:",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ')
  return {
    name: 'verity-csp',
    apply: 'build',
    transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: policy }, injectTo: 'head-prepend' }],
  }
}

export default defineConfig({
  base: process.env.BASE_PATH ?? '/',
  plugins: [react(), tailwindcss(), csp(process.env.VITE_API_URL ?? 'http://localhost:8000')],
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['harper.js'] },
  build: { chunkSizeWarningLimit: 1500 },
  test: { environment: 'jsdom', include: ['src/**/*.test.{ts,tsx}'] },
} as never)
