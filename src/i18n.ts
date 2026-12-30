// Each page and its PDF worker use a single locale for their entire lifetime.
export type Language = 'en' | 'zh-CN'
const preference = 'moyu.language'

function readLanguage(): Language {
  try {
    // Workers have no localStorage. The editor passes its locale as the worker name.
    if (typeof self === 'undefined') return 'en'
    const saved = typeof window === 'undefined' ? self.name : localStorage.getItem(preference)
    if (saved === 'zh-CN') return saved
  } catch {
    // A browser can restrict storage for embedded or private sessions.
  }
  return 'en'
}

export const language = readLanguage()
export const t = (english: string, chinese: string) => (language === 'zh-CN' ? chinese : english)

export function changeLanguage(next: Language) {
  localStorage.setItem(preference, next)
  location.reload()
}
