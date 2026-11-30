import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'url'
import path from 'path'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// builds the DESKTOP renderer (src/renderer) with the iOS shim injected —
// the whole app, not the remote. root is the project root so app.jsx and
// its component/style imports resolve unchanged.
export default defineConfig({
  root: path.resolve(__dirname, '..'),
  base: './',
  plugins: [react()],
  build: {
    outDir: path.resolve(__dirname, 'dist'),
    emptyOutDir: true,
    rollupOptions: {
      input: path.resolve(__dirname, 'index.html')
    }
  },
  server: {
    fs: { allow: [path.resolve(__dirname, '..')] }
  }
})
