/** The browser's own speech reading, where it has one. The sound leaves the device, so a person agrees first. */

interface Recognition {
  lang: string
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onend: (() => void) | null
  onerror: (() => void) | null
  start(): void
}

const AGREED = 'mf.speech.agreed'

const maker = (): (new () => Recognition) | undefined => {
  const w = window as unknown as Record<string, (new () => Recognition) | undefined>
  return w.SpeechRecognition ?? w.webkitSpeechRecognition
}

export const speechAvailable = () => maker() !== undefined
export const speechAllowed = () => localStorage.getItem(AGREED) === 'yes'
export const allowSpeech = () => localStorage.setItem(AGREED, 'yes')

/** Listens for one sentence. `done` is called when it stops, whether or not anything was heard. */
export function listen(lang: string, heard: (text: string) => void, done: () => void): void {
  const Make = maker()
  if (!Make || !speechAllowed()) {
    done()
    return
  }
  const recognition = new Make()
  recognition.lang = lang
  recognition.onresult = (event) => heard(event.results[0]?.[0]?.transcript ?? '')
  recognition.onend = done
  recognition.onerror = done
  recognition.start()
}
