import { channelsApi } from '@mubinflow/contracts'
import { useParams } from 'react-router'
import { useSession } from '@/entities/session'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { LinkButton, PrintButton, QueryView } from '@/shared/ui'

const cell = 'border-b border-black/30 py-1 pe-3 text-start'

/** The claim letter to a delivery app: what its statement kept that our orders do not bear out. */
export default function AppClaimPage() {
  const { id = '' } = useParams()
  const t = useT('payments')
  const channels = useT('channels')
  const format = useFormat()
  const { me } = useSession()
  const statement = useApi(channelsApi.statement, { params: { id } })
  return (
    <QueryView query={statement}>
      {(data) => {
        const claims = data.differences.filter((d) => d.state === 'open' && d.claimFils > 0)
        return (
          <main className="mx-auto grid max-w-[210mm] gap-4 p-6 text-black">
            <div className="flex gap-2" data-no-print>
              <PrintButton />
              <LinkButton to="/money/fee-check" variant="quiet">
                {t('common:close')}
              </LinkButton>
            </div>
            <p>{format.date(new Date().toISOString().slice(0, 10))}</p>
            <p>{t('fee.to', { name: data.appName })}</p>
            <h1 className="text-xl font-bold">{t('fee.app_subject', { date: format.date(data.paidOn) })}</h1>
            <p>
              {t('fee.app_body', {
                date: format.date(data.paidOn),
                amount: format.money(data.claimFils),
              })}
            </p>
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className={cell}>{t('fee.reference')}</th>
                  <th className={cell}>{t('payout.date')}</th>
                  <th className={cell}>{t('fee.what')}</th>
                  <th className={cell}>{t('fee.expected')}</th>
                  <th className={cell}>{t('fee.paid')}</th>
                  <th className={cell}>{t('fee.claim')}</th>
                </tr>
              </thead>
              <tbody>
                {claims.map((d) => (
                  <tr key={d.id}>
                    <td className={cell}>
                      <bdi>{d.ref ?? '–'}</bdi>
                    </td>
                    <td className={cell}>{d.orderDay ? format.date(d.orderDay) : '–'}</td>
                    <td className={cell}>{channels(`diff.${d.kind}`)}</td>
                    <td className={cell}>{format.money(d.expectedFils)}</td>
                    <td className={cell}>{format.money(d.actualFils)}</td>
                    <td className={cell}>{format.money(d.claimFils)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p>{t('fee.regards')}</p>
            <p>
              {me.company.name}
              <br />
              {me.user.name}
            </p>
          </main>
        )
      }}
    </QueryView>
  )
}
