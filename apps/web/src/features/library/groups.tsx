import type { LibraryDishDetail, LibraryGroupPlan } from '@mubinflow/contracts'
import type { Fils } from '@mubinflow/core'
import { useI18n, useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Badge, CheckboxField, MoneyField } from '@/shared/ui'

/** What the person changed about one group. Left out: as suggested. */
export interface GroupAnswer {
  include: boolean
  prices: Record<string, Fils | null>
}

export const toGroupChoices = (groups: readonly LibraryGroupPlan[], answers: Record<string, GroupAnswer>) =>
  groups.map((g) => ({
    key: g.key,
    include: answers[g.key]?.include ?? true,
    prices: Object.fromEntries(
      g.options.map((o) => [o.key, answers[g.key]?.prices[o.key] ?? o.priceFils] as const),
    ),
  }))

/** The sizes, extras and "without" of the chosen dishes, with suggested prices to change. */
export function GroupChoices({
  groups,
  dishes,
  answers,
  priced,
  onChange,
}: {
  groups: LibraryGroupPlan[]
  dishes: LibraryDishDetail[]
  answers: Record<string, GroupAnswer>
  /** Whether this person may set prices. */
  priced: boolean
  onChange: (key: string, answer: GroupAnswer) => void
}) {
  const t = useT('library')
  const localName = useLocalName()
  const format = useFormat()
  const comma = useI18n().lang === 'ar' ? '، ' : ', '
  const names = (keys: string[]) =>
    keys
      .flatMap((k) => dishes.find((d) => d.key === k) ?? [])
      .map(localName)
      .join(comma)
  return (
    <ul className="grid gap-4">
      {groups.map((group) => {
        const answer = answers[group.key] ?? { include: true, prices: {} }
        const costs = group.options.some((o) => o.priceFils > 0)
        const locked = !priced && costs && !group.existing
        const price = (key: string, suggested: Fils) =>
          key in answer.prices ? (answer.prices[key] ?? null) : suggested
        return (
          <li key={group.key} className="grid gap-2 rounded-card border border-line p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CheckboxField
                label={`${localName(group)}: ${names(group.dishKeys)}`}
                checked={answer.include && !locked}
                disabled={locked}
                onChange={(include) => onChange(group.key, { ...answer, include })}
              />
              {group.existing && <Badge>{t('groups.existing')}</Badge>}
            </div>
            {locked && <p className="text-sm text-ink-soft">{t('groups.locked')}</p>}
            {answer.include && !locked && (
              <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {group.options.map((o) => (
                  <li key={o.key} className="flex items-center justify-between gap-3">
                    <span className="min-w-0">{localName(o)}</span>
                    {!group.existing && priced && o.priceFils > 0 ? (
                      <div className="w-28">
                        <MoneyField
                          label={
                            <span className="sr-only">
                              {t('groups.price', { group: localName(group), name: localName(o) })}
                            </span>
                          }
                          value={price(o.key, o.priceFils)}
                          onChange={(value) =>
                            onChange(group.key, { ...answer, prices: { ...answer.prices, [o.key]: value } })
                          }
                        />
                      </div>
                    ) : (
                      o.priceFils > 0 && (
                        <span className="num text-ink-soft">+{format.money(o.priceFils)}</span>
                      )
                    )}
                  </li>
                ))}
              </ul>
            )}
          </li>
        )
      })}
    </ul>
  )
}
