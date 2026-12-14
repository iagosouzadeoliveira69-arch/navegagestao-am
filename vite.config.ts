import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

// base './' permite publicar no GitHub Pages (subpasta) e no Lovable sem ajuste.
export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
})
