import { call, type TextDoc } from './lib'

type Commit = (path: string, text: string, revision: string) => Promise<string>
const commit: Commit = (path, text, revision) => call('save_text', { path, text, revision })

// Only one save per document can run at once. Edits made during I/O are
// committed with the revision returned by the previous successful write.
export class TextBuffer {
  text: string
  error = ''
  private saved: string
  private revision: string
  private newline: string
  private timer?: ReturnType<typeof setTimeout>
  private inflight?: Promise<boolean>

  constructor(
    readonly path: string,
    doc: TextDoc,
    private change: () => void,
    private write: Commit = commit,
  ) {
    this.revision = doc.revision
    this.newline = doc.text.includes('\r\n') ? '\r\n' : '\n'
    this.text = this.saved = doc.text.replace(/\r\n/g, '\n')
  }
  get dirty() {
    return this.text !== this.saved || !!this.inflight
  }
  get content() {
    return this.newline === '\n' ? this.text : this.text.replace(/\n/g, '\r\n')
  }
  edit(value: string) {
    this.text = value
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.flush(), 650)
    this.change()
  }
  cancel() {
    clearTimeout(this.timer)
  }
  flush(): Promise<boolean> {
    clearTimeout(this.timer)
    if (this.inflight) return this.inflight
    if (this.text === this.saved) {
      this.error = ''
      return Promise.resolve(true)
    }
    this.inflight = this.drain().finally(() => {
      this.inflight = undefined
      this.change()
    })
    return this.inflight
  }
  private async drain() {
    try {
      while (this.text !== this.saved) {
        const snapshot = this.text
        this.revision = await this.write(this.path, this.content, this.revision)
        this.saved = snapshot
      }
      this.error = ''
      return true
    } catch (e) {
      this.error = String(e)
      return false
    }
  }
}
