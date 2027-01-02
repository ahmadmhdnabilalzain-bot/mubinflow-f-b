import type { RoundPick } from '@mubinflow/contracts'
import { useI18n, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'

/** What one person chose, and where it stands. */
export function Choice({ pick }: { pick: RoundPick }) {
  const t = useT('ordering')
  const { lang } = useI18n()
  const format = useFormat()
  return (
    <div className="rounded-card border border-line bg-surface p-3">
      <p className="flex justify-between gap-3 font-semibold">
        <bdi>{pick.name}</bdi>
        <span className="num">{format.money(pick.totalFils)}</span>
      </p>
      <ul>
        {pick.lines.map((line, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a choice's lines have no identity of their own
          <li key={i}>
            <span className="num">{line.qty} × </span>
            <bdi>{(lang === 'ar' && line.nameAr) || line.name}</bdi>
          </li>
        ))}
      </ul>
      <p className="text-sm text-ink-soft">{t(`round.state.${pick.state}`)}</p>
    </div>
  )
}
