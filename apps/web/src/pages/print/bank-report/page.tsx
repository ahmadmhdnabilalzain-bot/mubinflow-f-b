import { type BankReport, ledgerApi } from '@mubinflow/contracts'
import { ArrowLeft } from 'lucide-react'
import { useNavigate } from 'react-router'
import { useSession } from '@/entities/session'
import { Statement } from '@/features/ledger/statements'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, PrintButton, QueryView, Table } from '@/shared/ui'
import { PaperHead } from '@/widgets/paper-head'

/** What a bank or an investor asks for: a year of income, costs and money, signed by the venue. */
export default function BankReportPage() {
  const t = useT('ledger')
  const navigate = useNavigate()
  const report = useApi(ledgerApi.bankReport)
  return (
    <main className="mx-auto max-w-3xl px-4 py-6 text-black">
      <div className="mb-5 flex justify-between gap-3 print:hidden">
        <Button
          variant="quiet"
          icon={<ArrowLeft className="size-4 rtl:-scale-x-100" aria-hidden />}
          onClick={() => navigate(-1)}
        >
          {t('common:back')}
        </Button>
        <PrintButton />
      </div>
      <QueryView query={report}>{(data) => <Sheet data={data} />}</QueryView>
    </main>
  )
}

function Sheet({ data }: { data: BankReport }) {
  const t = useT('ledger')
  const format = useFormat()
  const { me } = useSession()
  const money = (fils: number) => <bdi className="num">{format.amount(fils)}</bdi>
  const sum = (of: (m: BankReport['months'][number]) => number) => data.months.reduce((s, m) => s + of(m), 0)
  const income = sum((m) => m.incomeFils)
  const costs = sum((m) => m.costFils)
  return (
    <article className="grid gap-5">
      <header>
        <PaperHead period={data} />
        <h1 className="text-xl font-bold">{t('bank_report.title')}</h1>
        <p>{me.company.legalName}</p>
        <p>{t('month.report_period', { from: format.date(data.from), to: format.date(data.to) })}</p>
      </header>
      <dl className="grid grid-cols-2 gap-1">
        <dt>{t('bank_report.income')}</dt>
        <dd className="text-end">{money(income)}</dd>
        <dt>{t('bank_report.costs')}</dt>
        <dd className="text-end">{money(costs)}</dd>
        <dt className="font-bold">{t('books.profit')}</dt>
        <dd className="text-end font-bold">{money(income - costs)}</dd>
        <dt>{t('bank_report.loans')}</dt>
        <dd className="text-end">{money(data.loansFils)}</dd>
      </dl>
      <Table
        caption={t('bank_report.by_month')}
        rows={data.months}
        rowKey={(m) => m.month}
        columns={[
          { key: 'month', header: t('month.report_month'), cell: (m) => <bdi dir="ltr">{m.month}</bdi> },
          { key: 'income', header: t('bank_report.income'), align: 'end', cell: (m) => money(m.incomeFils) },
          { key: 'costs', header: t('bank_report.costs'), align: 'end', cell: (m) => money(m.costFils) },
          {
            key: 'profit',
            header: t('books.profit'),
            align: 'end',
            cell: (m) => money(m.incomeFils - m.costFils),
          },
          { key: 'money', header: t('books.closing'), align: 'end', cell: (m) => money(m.moneyFils) },
        ]}
      />
      {(['balance', 'flow'] as const).map((kind) => (
        <section key={kind} className="grid gap-2">
          <h2 className="text-lg font-semibold">{t(`books.${kind}`)}</h2>
          <Statement kind={kind} from={data.from} to={data.to} branchId="" />
        </section>
      ))}
      <section className="grid gap-6 pt-6">
        <p>{t('bank_report.declaration')}</p>
        {['bank_report.name', 'bank_report.signature', 'bank_report.date'].map((k) => (
          <p key={k} className="border-b border-black pb-1">
            {t(k as 'bank_report.name')}
          </p>
        ))}
      </section>
    </article>
  )
}
