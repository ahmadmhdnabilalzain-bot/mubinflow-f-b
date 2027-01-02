import { localDate } from '@mubinflow/core'
import { useLegalEntities } from '@/entities/legal-entity'
import { useSession } from '@/entities/session'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'

/**
 * Whose paper this is, for what is printed from a screen: the company, its tax number, the branch and, where the figures
 * cover days, which days. Never shown on the screen.
 */
export function PaperHead({
  business,
  period,
}: {
  /** The company the figures are of, where it is not the one of the branch at the screen. */
  business?: { name: string; trn: string | null } | undefined
  period?: { from: string; to: string } | undefined
}) {
  const t = useT('common')
  const format = useFormat()
  const { me, branch } = useSession()
  const { entityOf } = useLegalEntities()
  const own = entityOf(branch.id, localDate(new Date()))
  const whose = business ?? { name: own?.name ?? me.company.legalName, trn: own ? own.trn : me.company.trn }
  return (
    // A page that names the company itself takes the place of the one every screen has.
    <div
      className={
        business || period
          ? 'mb-4 hidden print:block'
          : 'mb-4 hidden print:block [main:has([data-paper-head])_&]:print:hidden'
      }
      {...(business || period ? { 'data-paper-head': true } : {})}
    >
      <p className="font-semibold">{whose.name}</p>
      {whose.trn && <p>{t('paper_head.trn', { trn: whose.trn })}</p>}
      {!business && <p>{branch.name}</p>}
      {period && (
        <p>{t('paper_head.period', { from: format.date(period.from), to: format.date(period.to) })}</p>
      )}
      <p>{t('paper_head.printed', { date: format.date(localDate(new Date())) })}</p>
    </div>
  )
}
