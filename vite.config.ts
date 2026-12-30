import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { cpSync } from 'node:fs'

for (const folder of ['cmaps', 'standard_fonts', 'wasm']) {
  cpSync('node_modules/pdfjs-dist/' + folder, 'public/pdfjs/' + folder, { recursive: true })
}
cpSync('node_modules/pdfjs-dist/LICENSE', 'public/pdfjs/LICENSE')
cpSync('node_modules/lucide-react/LICENSE', 'public/licenses/lucide-react.txt')
export default defineConfig({
  plugins: [react()],
  server: { port: 1420, strictPort: true, watch: { ignored: ['**/src-tauri/**'] } },
  clearScreen: false,
  build: { target: ['es2022', 'safari17'] },
})
