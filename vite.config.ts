import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { cpSync } from 'node:fs'
import { prepareFonts } from './scripts/pdf-fonts.mjs'

prepareFonts()

for (const folder of ['cmaps', 'standard_fonts', 'wasm']) {
  cpSync('node_modules/pdfjs-dist/' + folder, 'public/pdfjs/' + folder, { recursive: true })
}
cpSync('node_modules/pdfjs-dist/LICENSE', 'public/pdfjs/LICENSE')
cpSync('node_modules/lucide-react/LICENSE', 'public/licenses/lucide-react.txt')
cpSync('node_modules/@embedpdf/pdfium/LICENSE', 'public/licenses/embedpdf.txt')
cpSync('node_modules/@embedpdf/pdfium/LICENSE.pdfium', 'public/licenses/pdfium.txt')
cpSync('node_modules/@expo-google-fonts/noto-sans-sc/LICENSE_FONT', 'public/licenses/noto-sans-sc.txt')
export default defineConfig({
  optimizeDeps: { include: ['@embedpdf/pdfium', '@pdf-lib/fontkit'] },
  worker: { format: 'es' },
  plugins: [react()],
  server: { port: 1420, strictPort: true, watch: { ignored: ['**/src-tauri/**'] } },
  clearScreen: false,
  build: { target: ['es2022', 'safari17'] },
})
