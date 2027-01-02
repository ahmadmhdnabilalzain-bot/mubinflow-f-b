import type { Campaign } from '@mubinflow/contracts'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { broughtBack } from './comparison.ts'

/** What a campaign brought, said against those who got nothing. */
export function ComparisonNote({ comparison }: { comparison: NonNullable<Campaign['comparison']> }) {
  const t = useT('guests')
  const format = useFormat()
  const result = broughtBack(comparison)
  return (
    <div className="grid gap-1 text-sm">
      <p>
        {t('compare.written', {
          people: comparison.written,
          came: comparison.writtenCame,
          each: format.money(result.eachFils),
        })}
      </p>
      <p>
        {t('compare.held', {
          people: comparison.held,
          came: comparison.heldCame,
          each: format.money(result.heldEachFils),
        })}
      </p>
      <p className="font-semibold">
        {result.extraFils > 0
          ? t('compare.extra', { amount: format.money(result.extraFils) })
          : t('compare.nothing_more')}
      </p>
      {!comparison.complete && <p className="text-ink-soft">{t('compare.running')}</p>}
      {result.small && <p className="text-ink-soft">{t('compare.small')}</p>}
    </div>
  )
}
