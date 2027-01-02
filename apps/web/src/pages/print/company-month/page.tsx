import { type AccountMonth, ledgerApi } from '@mubinflow/contracts'
import { localDate } from '@mubinflow/core'
import { ArrowLeft } from 'lucide-react'
import { useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, ExportButton, PrintButton, QueryView, Table, TextField } from '@/shared/ui'
import { PaperHead } from '@/widgets/paper-head'

/** What a company's people signed in a month, to send with the monthly request for payment. */
export default function CompanyMonthPage() {
  const { id = '' } = useParams()
  const t = useT('ledger')
  const navigate = useNavigate()
  const [month, setMonth] = useState(() => localDate(new Date()).slice(0, 7))
  const report = useApi(ledgerApi.accountMonth, { params: { id }, query: { month }, keepPrevious: true })
  return (
    <main className="mx-auto max-w-2xl px-4 py-6 text-black">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3 print:hidden">
        <Button
          variant="quiet"
          icon={<ArrowLeft className="size-4 rtl:-scale-x-100" aria-hidden />}
          onClick={() => navigate(-1)}
        >
          {t('common:back')}
        </Button>
        <TextField
          label={t('statement.month')}
          type="month"
          value={month}
          onChange={(e) => e.target.value && setMonth(e.target.value)}
        />
        <ExportButton
          fileName={`${report.data?.account.name ?? ''}-${month}`}
          rows={report.data?.lines ?? []}
          columns={[
            { header: t('date'), value: (l) => l.date, kind: 'date' },
            { header: t('accounts.invoice'), value: (l) => l.invoiceNumber ?? `#${l.number}` },
            { header: t('people.signed_by'), value: (l) => l.person ?? '' },
            { header: t('amount'), value: (l) => l.amountFils, kind: 'money' },
          ]}
        />
        <PrintButton />
      </div>
      <QueryView query={report}>{(data) => <Sheet data={data} />}</QueryView>
    </main>
  )
}

function Sheet({ data }: { data: AccountMonth }) {
  const t = useT('ledger')
  const format = useFormat()
  const localName = useLocalName()
  const money = (fils: number) => <bdi className="num">{format.money(fils)}</bdi>
  return (
    <article className="grid gap-5">
      <header>
        <PaperHead period={data} />
        <h1 className="text-xl font-bold">{t('people.report', { month: format.month(data.month) })}</h1>
        <p>{localName(data.account)}</p>
        {data.account.trn && <p>{t('common:paper_head.trn', { trn: data.account.trn })}</p>}
      </header>
      <Table
        caption={t('people.by_person')}
        rows={data.people}
        rowKey={(p) => `${p.name}:${p.reference}`}
        columns={[
          {
            key: 'who',
            header: t('people.name'),
            cell: (p) => `${p.name ?? t('people.nobody')}${p.reference ? ` (${p.reference})` : ''}`,
          },
          { key: 'count', header: t('people.bills'), align: 'end', cell: (p) => format.number(p.count) },
          { key: 'amount', header: t('amount'), align: 'end', cell: (p) => money(p.amountFils) },
        ]}
      />
      <Table
        caption={t('people.each_bill')}
        rows={data.lines}
        rowKey={(l) => `${l.number}:${l.date}:${l.amountFils}`}
        columns={[
          { key: 'date', header: t('date'), cell: (l) => format.date(l.date) },
          {
            key: 'invoice',
            header: t('accounts.invoice'),
            cell: (l) => <bdi dir="ltr">{l.invoiceNumber ?? `#${l.number}`}</bdi>,
          },
          { key: 'who', header: t('people.signed_by'), cell: (l) => l.person ?? '' },
          { key: 'amount', header: t('amount'), align: 'end', cell: (l) => money(l.amountFils) },
        ]}
      />
      <p className="flex justify-between border-black border-t pt-2 font-bold">
        <span>{t('people.total')}</span>
        {money(data.totalFils)}
      </p>
      <p className="text-sm">{t('people.not_an_invoice')}</p>
    </article>
  )
}
