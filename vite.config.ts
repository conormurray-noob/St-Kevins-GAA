import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  // local booking API: npm run dev:bookings
  server: { proxy: { '/api': 'http://localhost:8899' } },
})
