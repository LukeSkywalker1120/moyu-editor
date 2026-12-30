import { language, t } from './i18n'
// All geometry is in the unrotated PDF user space. IDs refer to the original
// page object list, never to PDF.js text spans (which merge and split runs).
export type PdfRun = {
  id: number
  text: string
  left: number
  bottom: number
  right: number
  top: number
  x: number
  y: number
  size: number
  color: [number, number, number]
  bold: boolean
}

type Removal = { pageNumber: number; ids: number[] }
export type PdfRequest = { bytes: Uint8Array } & ({ pageNumber: number } | { removals: Removal[] })
export type PdfResponse = { result: PdfRun[] | Uint8Array } | { error: string }

let engine: Worker | undefined
let idle: ReturnType<typeof setTimeout>
let pending = Promise.resolve()

// One document at a time bounds WASM memory use. Destroy the worker on idle
// since WebAssembly memory can grow but cannot be shrunk after a large file.
function stop() {
  engine?.terminate()
  engine = undefined
}

function run<T>(request: PdfRequest) {
  const task = pending.then(
    () =>
      new Promise<T>((resolve, reject) => {
        clearTimeout(idle)
        const worker = (engine ??= new Worker(new URL('./pdfEngine.worker.ts', import.meta.url), {
          type: 'module',
          name: language,
        }))
        worker.onmessage = ({ data }: MessageEvent<PdfResponse>) => {
          if ('error' in data) {
            stop()
            reject(new Error(data.error))
          } else {
            idle = setTimeout(stop, 30000)
            resolve(data.result as T)
          }
        }
        worker.onerror = worker.onmessageerror = () => {
          stop()
          reject(
            new Error(
              t('Could not start the PDF text editor. Try again.', '无法启动 PDF 文字编辑器，请重试。'),
            ),
          )
        }
        // Clone, don't transfer: the original bytes still back preview and undo.
        worker.postMessage(request)
      }),
  )
  pending = task.then(
    () => {},
    () => {},
  )
  return task
}

export function readRuns(bytes: Uint8Array, pageNumber: number): Promise<PdfRun[]> {
  return run({ bytes, pageNumber })
}

export function removeRuns(bytes: Uint8Array, removals: Removal[]): Promise<Uint8Array> {
  if (!removals.some((r) => r.ids.length)) return Promise.resolve(bytes.slice())
  return run({ bytes, removals })
}
