import { readFileSync } from 'node:fs'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

/** Content-Security-Policy for the static build (hosts such as GitHub Pages cannot set headers). */
function csp(apiUrl: string): Plugin {
  const policy = [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval' blob: https://cdn.jsdelivr.net",
    `connect-src 'self' data: blob: ${new URL(apiUrl).origin} https://huggingface.co https://*.huggingface.co https://*.hf.co https://cdn.jsdelivr.net https://api.crossref.org`,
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

/**
 * Hosts with small upload limits (the Hugging Face Space) set WASM_CDN=1: the two large
 * WebAssembly files are then fetched from jsDelivr, pinned to the installed versions.
 */
function wasmFromCdn() {
  const version = (name: string) => JSON.parse(readFileSync(new URL(`./node_modules/${name}/package.json`, import.meta.url), 'utf8')).version
  return (filename: string) => {
    const found = /(ort-wasm-simd-threaded\.[a-z]+|harper_wasm_bg)-[\w-]{8}\.wasm$/.exec(filename)
    if (!found) return undefined
    const name = found[1] === 'harper_wasm_bg' ? 'harper.js' : 'onnxruntime-web'
    return `https://cdn.jsdelivr.net/npm/${name}@${version(name)}/dist/${found[1]}.wasm`
  }
}

export default defineConfig({
  experimental: process.env.WASM_CDN ? { renderBuiltUrl: wasmFromCdn() } : {},
  base: process.env.BASE_PATH ?? '/',
  plugins: [react(), tailwindcss(), csp(process.env.VITE_API_URL ?? 'http://localhost:8000')],
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['harper.js'] },
  build: { chunkSizeWarningLimit: 1500 },
  test: { environment: 'jsdom', include: ['src/**/*.test.{ts,tsx}'] },
} as never)
