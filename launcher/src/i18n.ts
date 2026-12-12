import { idID } from './locales/id'
import type { Language } from './types'

export const LAUNCHER_LANGUAGES: readonly [Language, string][] = [
  ['auto', 'System Default'],
  ['en', 'English'],
  ['id', 'Bahasa Indonesia'],
]

type Locale = Exclude<Language, 'auto'>
type Messages = Readonly<Record<string, string>>

// English is the source text itself; Indonesian is the only shipped catalog.
const catalogs: Record<Locale, () => Promise<Messages>> = {
  en: async () => ({}),
  id: async () => idID,
}

let language: Locale = 'en'
let messages: Messages = {}
let request = 0

export function systemLocale(tags: readonly string[]): Locale {
  for (const tag of tags) {
    try {
      const locale = new Intl.Locale(tag.replaceAll('_', '-'))
      if (locale.language === 'id') return 'id'
    } catch {
      // Ignore malformed OS language tags.
    }
  }
  return 'en'
}

/** Keep the saved preference separate from the language currently displayed. */
export async function setLanguage(value: string, system: string | null): Promise<Language | null> {
  const serial = ++request
  const preference: Language = value === 'auto' || Object.hasOwn(catalogs, value) ? (value as Language) : 'auto'
  const next = preference === 'auto'
    ? systemLocale(system ? [system, ...navigator.languages] : navigator.languages)
    : preference
  const table = await catalogs[next]()
  if (serial !== request) return null
  messages = table
  language = next
  document.documentElement.lang = next
  document.documentElement.dir = 'ltr'
  return preference
}

export function getLanguage(): Locale {
  return language
}

export function t(source: string, ...args: (string | number)[]): string {
  const text = Object.hasOwn(messages, source) ? messages[source] : source
  if (!args.length) return text
  return text.replace(/\{(\d+)\}/g, (key, index) => {
    const value = args[Number(index)]
    return value == null ? key : String(value)
  })
}
