import { catalogApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { CheckboxField, TextField } from '@/shared/ui'

/** Pick menu items for a reward or a pass. */
export function ItemChoice({
  label,
  value,
  onChange,
}: {
  label: string
  value: string[]
  onChange: (ids: string[]) => void
}) {
  const t = useT('guests')
  const localName = useLocalName()
  const items = useApi(catalogApi.itemIndex)
  const [q, setQ] = useState('')
  const shown = (items.data ?? []).filter(
    (i) => value.includes(i.id) || localName(i).toLowerCase().includes(q.trim().toLowerCase()),
  )
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-1 text-sm font-medium">{label}</legend>
      {items.data?.length === 0 ? (
        <p className="text-ink-soft">{t('reward.no_items')}</p>
      ) : (
        <>
          <TextField
            label={t('common:search')}
            hideLabel
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <div className="max-h-56 overflow-y-auto rounded-control border border-line px-3 py-1">
            {shown.map((item) => (
              <CheckboxField
                key={item.id}
                label={localName(item)}
                checked={value.includes(item.id)}
                onChange={(on) => onChange(on ? [...value, item.id] : value.filter((v) => v !== item.id))}
              />
            ))}
          </div>
        </>
      )}
    </fieldset>
  )
}
