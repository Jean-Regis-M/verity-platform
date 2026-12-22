import { defineConfig, devices } from '@playwright/test'

const live = process.env.E2E_BASE_URL
const python = process.env.E2E_PYTHON ?? 'python'

export default defineConfig({
  testDir: './e2e',
  outputDir: './test-results',
  timeout: 120_000,
  expect: { timeout: 45_000 },
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: live ?? 'http://localhost:4173/',
    channel: process.env.E2E_CHANNEL,
    screenshot: 'only-on-failure',
    ...devices['Desktop Chrome'],
  },
  webServer: live
    ? undefined
    : [
        { command: `${python} -m uvicorn verity.api.main:app --port 8000`, url: 'http://localhost:8000/health', env: { PYTHONPATH: '../../services/api', ALLOWED_ORIGINS: 'http://localhost:4173' }, reuseExistingServer: !process.env.CI, timeout: 120_000 },
        { command: 'npm run build && npx vite preview --port 4173 --strictPort', url: 'http://localhost:4173', reuseExistingServer: !process.env.CI, timeout: 240_000 },
      ],
})
