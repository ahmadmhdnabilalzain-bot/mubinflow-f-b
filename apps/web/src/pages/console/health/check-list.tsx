import type { HealthCheck, HealthLevel } from '@mubinflow/contracts'
import { useI18n, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Badge } from '@/shared/ui'

const TONE = { ok: 'good', warn: 'warn', bad: 'danger', off: 'neutral' } as const
/** What needs something done comes first. */
const ORDER: Record<HealthLevel, number> = { bad: 0, warn: 1, off: 2, ok: 3 }

export const worstFirst = (checks: readonly HealthCheck[]) =>
  [...checks].sort((a, b) => ORDER[a.level] - ORDER[b.level])

/** One line for each thing that was looked at: how it is, and what to do about it. */
export function CheckList({ checks }: { checks: readonly HealthCheck[] }) {
  const t = useT('upkeep')
  const { lookup } = useI18n()
  const format = useFormat()
  const filled = (check: HealthCheck) =>
    Object.fromEntries(
      Object.entries(check.params).map(([name, value]) => [
        name,
        name === 'when' ? format.dateTime(String(value)) : value,
      ]),
    )
  return (
    <ul className="divide-y divide-line">
      {worstFirst(checks).map((check) => {
        const params = filled(check)
        // Not every state has something to do.
        const advised = lookup('upkeep', `advice.${check.key}.${check.code}`)
        return (
          <li key={check.key} data-testid={`check-${check.key}`} className="py-3 first:pt-0 last:pb-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-medium">{t(`check.${check.key}`)}</h3>
              <Badge tone={TONE[check.level]}>{t(`level.${check.level}`)}</Badge>
            </div>
            <p className="mt-1">{t(`health.${check.key}.${check.code}`, params)}</p>
            {advised && check.level !== 'ok' && (
              <p className="mt-1 text-sm text-ink-soft">{t(`advice.${check.key}.${check.code}`, params)}</p>
            )}
          </li>
        )
      })}
    </ul>
  )
}
