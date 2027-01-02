import type { SectionItem, Subgroup } from '@mubinflow/contracts'
import { Plus, Trash2 } from 'lucide-react'
import { useLocalName, useT } from '@/shared/i18n'
import { Button, CheckboxField, TextField } from '@/shared/ui'

/** Headings inside a section, and the dishes under each. A dish stands under one heading at most. */
export function SubgroupsField({
  items,
  value,
  onChange,
}: {
  items: readonly SectionItem[]
  value: Subgroup[]
  onChange: (value: Subgroup[]) => void
}) {
  const t = useT('catalog')
  const localName = useLocalName()
  const change = (at: number, part: Partial<Subgroup>) =>
    onChange(value.map((g, i) => (i === at ? { ...g, ...part } : g)))
  const put = (at: number, id: string, on: boolean) =>
    onChange(
      value.map((g, i) => ({
        ...g,
        itemIds: [...g.itemIds.filter((other) => other !== id), ...(i === at && on ? [id] : [])],
      })),
    )
  return (
    <fieldset className="grid gap-3">
      <legend className="mb-1 font-medium">{t('sections.subgroups')}</legend>
      <p className="text-sm text-ink-soft">{t('sections.subgroups_hint')}</p>
      {value.map((group, at) => (
        // The headings have no id of their own: their place in the list is what they are.
        // biome-ignore lint/suspicious/noArrayIndexKey: rows are only added at the end and removed whole
        <div key={at} className="grid gap-2 rounded-card border border-line p-3">
          <TextField
            label={t('sections.subgroup_name')}
            dir="ltr"
            maxLength={60}
            value={group.name}
            onChange={(e) => change(at, { name: e.target.value })}
          />
          <TextField
            label={t('sections.subgroup_name_ar')}
            dir="rtl"
            lang="ar"
            maxLength={60}
            value={group.nameAr ?? ''}
            onChange={(e) => change(at, { nameAr: e.target.value })}
          />
          <ul className="grid gap-1">
            {items.map((item) => (
              <li key={item.id}>
                <CheckboxField
                  label={localName(item)}
                  checked={group.itemIds.includes(item.id)}
                  onChange={(on) => put(at, item.id, on)}
                />
              </li>
            ))}
          </ul>
          <Button
            variant="quiet"
            size="sm"
            icon={<Trash2 className="size-4" aria-hidden />}
            onClick={() => onChange(value.filter((_, i) => i !== at))}
          >
            {t('sections.subgroup_remove')}
          </Button>
        </div>
      ))}
      <Button
        variant="secondary"
        size="sm"
        icon={<Plus className="size-4" aria-hidden />}
        onClick={() => onChange([...value, { name: '', nameAr: '', itemIds: [] }])}
      >
        {t('sections.subgroup_add')}
      </Button>
    </fieldset>
  )
}
