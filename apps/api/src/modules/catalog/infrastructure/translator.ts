import type { MenuLanguage } from '@mubinflow/contracts'
import type { Services } from '../../../platform/services.ts'

/** A translating service. What it returns is a draft that a person still has to approve. */
export interface Translator {
  translate(texts: readonly string[], lang: MenuLanguage): Promise<string[]>
}

/** Stands in while no account exists: it marks the text, so that nobody takes it for a translation. */
const practice: Translator = {
  translate: async (texts, lang) => texts.map((text) => `[${lang}] ${text}`),
}

let connected: Translator | null = null
export const setTranslator = (translator: Translator | null) => {
  connected = translator
}

/** Null on a live system without a real service: people then type or import translations. */
export const translator = (services: Services): Translator | null =>
  connected ?? (services.config.env === 'production' ? null : practice)
