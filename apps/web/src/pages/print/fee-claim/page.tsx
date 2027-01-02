import { type CheckedPayout, type LateMoney, paymentsApi } from '@mubinflow/contracts'
import { useParams } from 'react-router'
import { useSession } from '@/entities/session'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { LinkButton, PrintButton, QueryView } from '@/shared/ui'

/** The claim letter to a payment company: one payout that kept too much, or the money that has not arrived. */
export default function FeeClaimPage() {
  const { id = '' } = useParams()
  const t = useT('payments')
  const report = useApi(paymentsApi.feeCheck)
  return (
    <QueryView query={report}>
      {(data) => {
        const payout = data.payouts.find((p) => p.id === id && p.overFils > 0)
        return (
          <main className="mx-auto grid max-w-[210mm] gap-4 p-6 text-black">
            <div className="flex gap-2" data-no-print>
              <PrintButton />
              <LinkButton to="/money/fee-check" variant="quiet">
                {t('common:close')}
              </LinkButton>
            </div>
            {payout ? (
              <Overcharged payout={payout} />
            ) : id === 'late' && data.late.length > 0 ? (
              <Missing rows={data.late} />
            ) : (
              <p>{t('fee.nothing_over')}</p>
            )}
          </main>
        )
      }}
    </QueryView>
  )
}

function Frame({
  to,
  subject,
  body,
  children,
}: {
  to: string
  subject: string
  body: string
  children: React.ReactNode
}) {
  const t = useT('payments')
  const format = useFormat()
  const { me } = useSession()
  return (
    <>
      <p>{format.date(new Date().toISOString().slice(0, 10))}</p>
      <p>{t('fee.to', { name: to })}</p>
      <h1 className="text-xl font-bold">{subject}</h1>
      <p>{body}</p>
      {children}
      <p>{t('fee.regards')}</p>
      <p>
        {me.company.name}
        <br />
        {me.user.name}
      </p>
    </>
  )
}

const cell = 'border-b border-black/30 py-1 pe-3 text-start'

function Overcharged({ payout }: { payout: CheckedPayout }) {
  const t = useT('payments')
  const format = useFormat()
  return (
    <Frame
      to={payout.provider}
      subject={t('fee.over_subject', { date: format.date(payout.date) })}
      body={t('fee.over_body', {
        date: format.date(payout.date),
        gross: format.money(payout.grossFils),
        fee: format.money(payout.feeFils),
        vat: format.money(payout.feeVatFils),
        agreed: format.money(payout.expectedFeeFils),
        over: format.money(payout.overFils),
      })}
    >
      <table className="w-full text-sm">
        <thead>
          <tr>
            <th className={cell}>{t('payout.date')}</th>
            <th className={cell}>{t('fee.reference')}</th>
            <th className={cell}>{t('fee.card')}</th>
            <th className={cell}>{t('fee.amount')}</th>
            <th className={cell}>{t('fee.agreed')}</th>
          </tr>
        </thead>
        <tbody>
          {payout.lines.map((line) => (
            <tr key={`${line.takenAt}${line.reference}${line.invoiceNumber}`}>
              <td className={cell}>{format.dateTime(line.takenAt)}</td>
              <td className={cell}>
                <bdi>{[line.reference, line.invoiceNumber].filter(Boolean).join(' · ')}</bdi>
              </td>
              <td className={cell}>{line.scheme ? t(`fee.scheme.${line.scheme}`) : '–'}</td>
              <td className={cell}>{format.money(line.amountFils)}</td>
              <td className={cell}>{format.money(line.agreedFeeFils)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Frame>
  )
}

function Missing({ rows }: { rows: LateMoney[] }) {
  const t = useT('payments')
  const format = useFormat()
  const total = rows.reduce((sum, row) => sum + row.amountFils, 0)
  const names = [...new Set(rows.map((row) => row.provider).filter(Boolean))]
  return (
    <Frame
      to={names.join(', ') || t('fee.card_company')}
      subject={t('fee.late_subject')}
      body={t('fee.late_body', { amount: format.money(total), payments: rows.length })}
    >
      <table className="w-full text-sm">
        <thead>
          <tr>
            <th className={cell}>{t('payout.date')}</th>
            <th className={cell}>{t('fee.due')}</th>
            <th className={cell}>{t('fee.reference')}</th>
            <th className={cell}>{t('fee.amount')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td className={cell}>{format.dateTime(row.takenAt)}</td>
              <td className={cell}>{format.date(row.dueOn)}</td>
              <td className={cell}>
                <bdi>{[row.reference, row.invoiceNumber].filter(Boolean).join(' · ')}</bdi>
              </td>
              <td className={cell}>{format.money(row.amountFils)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Frame>
  )
}
