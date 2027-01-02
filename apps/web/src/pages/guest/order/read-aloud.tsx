import type { GuestMenu } from '@mubinflow/contracts'
import { useEffect, useRef, useState } from 'react'
import { verdict, type Wants } from './filter.ts'
import { spoken } from './spoken.ts'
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

/** The menu as it is on the screen, section by section: what was left off it is not read either. */
export function MenuAloud({ menu, wants }: { menu: GuestMenu; wants: Wants }) {
  const x = useText()
  const texts = () => {
    const items = new Map(menu.items.map((i) => [i.id, i]))
    return menu.sections.flatMap((section) => [
      x.name(section),
      ...section.itemIds.flatMap((id) => {
        const item = items.get(id)
        return item && verdict(item, items, wants) !== 'hide' ? [spoken(x, item, items)] : []
      }),
    ])
  }
  return <ReadAloud label={x.t('read.menu')} texts={texts} />
}
