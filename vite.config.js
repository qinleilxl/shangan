import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig({
  root: 'web',
  resolve: { dedupe: ['react', 'react-dom'] },
  plugins: [react()],
  build: { outDir: '../dist', emptyOutDir: true },
  server: { fs: { strict: true, deny: ['**/.env*', '**/.git/**', '**/data/**', '**/*.db*'] } },
})
