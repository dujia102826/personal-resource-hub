import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { prhPwa } from './scripts/pwa/vite-pwa-plugin.mjs'

// https://vite.dev/config/
export default defineConfig({
  // 3.2-B：构建结束后生成 Service Worker（仅本地构建产物，不涉网）
  plugins: [react(), tailwindcss(), prhPwa()],
})