import { Mic } from 'lucide-react'
import { useState } from 'react'
import { useI18n, useT } from '@/shared/i18n'
import { IconButton } from '@/shared/ui'
import { spokenQty } from './spoken.ts'

interface Recognition {
  lang: string
  onresult: (event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void
  onend: () => void
  start(): void
}
type Recogniser = new () => Recognition

/** Only where the browser can hear: the words are turned into a number by the browser's own service. */
const recogniser = (): Recogniser | undefined => {
  const w = window as unknown as { SpeechRecognition?: Recogniser; webkitSpeechRecognition?: Recogniser }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition
}

export function VoiceButton({ name, onHeard }: { name: string; onHeard: (qty: string) => void }) {
  const t = useT('stock')
  const { lang } = useI18n()
  const [listening, setListening] = useState(false)
  const Make = recogniser()
  if (!Make) return null
  const listen = () => {
    const hearing = new Make()
    hearing.lang = lang === 'ar' ? 'ar-AE' : 'en-AE'
    hearing.onresult = (event) => {
      const qty = spokenQty(event.results[0]?.[0]?.transcript ?? '')
      if (qty !== null) onHeard(qty)
    }
    hearing.onend = () => setListening(false)
    setListening(true)
    hearing.start()
  }
  return (
    <IconButton
      size="lg"
      label={t('count.say', { name })}
      aria-pressed={listening}
      className="border border-line"
      onClick={listen}
    >
      <Mic className="size-5" aria-hidden />
    </IconButton>
  )
}
