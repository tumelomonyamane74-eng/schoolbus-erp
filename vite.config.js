import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// While developing, the app runs on port 5173 and sends /api calls to the server on port 3000.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    host: true,
    proxy: { '/api': 'http://localhost:3000' },
  },
})
