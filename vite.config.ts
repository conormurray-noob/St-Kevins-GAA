import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { execFileSync } from 'node:child_process'

// When the editable content last changed, so the site can tell whether
// content/live.json (see scripts/build-live-content.mjs) is newer than this build
function contentTime(): number {
  try {
    const paths = ['content', 'public/uploads', ':!content/live.json', ':!content/fixtures.json', ':!content/lotto.json']
    return Number(execFileSync('git', ['log', '-1', '--format=%ct', '--', ...paths]).toString().trim()) || 0
  } catch {
    return 0 // no git history: always prefer the published content
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: { __CONTENT_TIME__: contentTime() },
  // local booking API: npm run dev:bookings
  server: { proxy: { '/api': 'http://localhost:8899' } },
})
