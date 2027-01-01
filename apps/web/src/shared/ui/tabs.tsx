import { Tabs as Radix } from 'radix-ui'
import type { ReactNode } from 'react'
import { useI18n } from '../i18n/index.tsx'

export function Tabs({
  tabs,
  value,
  onChange,
}: {
  tabs: { key: string; label: string; content: ReactNode }[]
  value: string
  onChange: (key: string) => void
}) {
  const { lang } = useI18n()
  return (
    <Radix.Root value={value} onValueChange={onChange} dir={lang === 'ar' ? 'rtl' : 'ltr'}>
      <Radix.List className="mb-5 flex gap-1 overflow-x-auto border-b border-line">
        {tabs.map((t) => (
          <Radix.Trigger
            key={t.key}
            value={t.key}
            className="-mb-px min-h-11 shrink-0 border-b-2 border-transparent px-4 font-medium text-ink-soft hover:text-ink data-[state=active]:border-brand data-[state=active]:text-ink"
          >
            {t.label}
          </Radix.Trigger>
        ))}
      </Radix.List>
      {tabs.map((t) => (
        <Radix.Content key={t.key} value={t.key}>
          {t.content}
        </Radix.Content>
      ))}
    </Radix.Root>
  )
}
