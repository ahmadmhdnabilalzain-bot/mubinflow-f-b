import { type GuestCard, guestsApi } from '@mubinflow/contracts'
import { Search } from 'lucide-react'
import { useDeferredValue, useState } from 'react'
import { useApi } from '@/shared/api'
import { useI18n, useLocalName, useT } from '@/shared/i18n'
import { Badge, TextField } from '@/shared/ui'

/** Allergies in red, wishes in plain: what whoever serves must not miss. */
export function Needs({
  allergies,
  avoids,
}: {
  allergies: { allergen: string; note: string | null }[]
  avoids: string[]
}) {
  const t = useT('guests')
  const { lookup } = useI18n()
  if (allergies.length === 0 && avoids.length === 0) return null
  return (
    <span className="flex flex-wrap gap-1.5">
      {allergies.map((a) => (
        <Badge key={a.allergen} tone="danger">
          {t(`allergen.${a.allergen}`)}
          {a.note ? ` (${a.note})` : ''}
        </Badge>
      ))}
      {avoids.map((tag) => (
        <Badge key={tag} tone="warn">
          {t('profile.wishes')}: {lookup('guests', `avoid.${tag}`) ?? tag}
        </Badge>
      ))}
    </span>
  )
}

export function Names({ items }: { items: { name: string; nameAr: string | null }[] }) {
  const localName = useLocalName()
  const { lang } = useI18n()
  return items.map(localName).join(lang === 'ar' ? '، ' : ', ')
}

/** Find one guest by number, phone or name, and pick them. */
export function GuestSearch({
  label,
  onPick,
  exclude,
}: {
  label: string
  onPick: (guest: GuestCard) => void
  exclude?: string
}) {
  const t = useT('guests')
  const [q, setQ] = useState('')
  const typed = useDeferredValue(q.trim())
  const found = useApi(guestsApi.lookup, {
    query: { q: typed },
    enabled: typed.length >= 3,
    keepPrevious: true,
  })
  const matches = typed.length >= 3 ? (found.data ?? []).filter((g) => g.id !== exclude) : []
  return (
    <div className="grid gap-2">
      <TextField
        label={label}
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        start={<Search className="size-4" aria-hidden />}
        hint={t('find.hint')}
      />
      {matches.length > 0 && (
        <ul className="grid gap-1">
          {matches.map((g) => (
            <li key={g.id}>
              <button
                type="button"
                className="min-h-11 w-full rounded-control border border-line px-3 text-start hover:bg-sunken"
                onClick={() => {
                  onPick(g)
                  setQ('')
                }}
              >
                <span className="font-medium">{g.name}</span>
                <span className="num text-sm text-ink-soft"> · {g.regularNumber}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
