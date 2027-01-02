import { useEffect, useRef, useState } from 'react'
import { useText } from './text.ts'
import { Button } from './ui.tsx'

/**
 * Reads with the phone's own voice, so it needs no account and no line. One sentence block at a time: phones cut a long
 * text off. Nothing is shown where the phone cannot speak.
 */
export function ReadAloud({ label, texts }: { label: string; texts: () => string[] }) {
  const x = useText()
  const [reading, setReading] = useState(false)
  const mine = useRef(false)
  const can = 'speechSynthesis' in window
  const stop = () => {
    if (mine.current) speechSynthesis.cancel()
    mine.current = false
    setReading(false)
  }
  // A page or sheet that is left stops talking.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when it goes away
  useEffect(() => stop, [])
  const start = () => {
    speechSynthesis.cancel()
    mine.current = true
    setReading(true)
    const lang = localStorage.getItem('mf.menu.lang') || x.lang
    const list = texts().map((text) => Object.assign(new SpeechSynthesisUtterance(text), { lang, rate: 0.9 }))
    const last = list.at(-1)
    if (last) last.onend = () => setReading(false)
    for (const utterance of list) speechSynthesis.speak(utterance)
  }
  if (!can) return null
  return (
    <Button look="secondary" aria-pressed={reading} onClick={reading ? stop : start}>
      <span aria-hidden>{reading ? '■ ' : '🔊 '}</span>
      {reading ? x.t('read.stop') : label}
    </Button>
  )
}
