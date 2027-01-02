import { type AccountStatement, ledgerApi } from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import { ArrowLeft } from 'lucide-react'
import { useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, PrintButton, QueryView, SelectField, Table, TextField } from '@/shared/ui'

/** The statement of one account, as it is sent to the customer. */
export default function StatementPage() {
  const { id = '' } = useParams()
  const t = useT('ledger')
  const navigate = useNavigate()
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [entityId, setEntityId] = useState('')
  // Shown only while the dates are one whole month.
  const month =
    from.endsWith('-01') && to === addDays(`${addDays(from, 32).slice(0, 7)}-01`, -1) ? from.slice(0, 7) : ''
  const statement = useApi(ledgerApi.accountStatement, {
    params: { id },
    query: { ...(from ? { from } : {}), ...(to ? { to } : {}), ...(entityId ? { entityId } : {}) },
    keepPrevious: true,
  })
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
        {(statement.data?.companies.length ?? 0) > 0 && (
          <SelectField
            label={t('statement.company')}
            value={entityId || statement.data?.companies[0]?.id || ''}
            onChange={(e) => setEntityId(e.target.value)}
            options={statement.data?.companies.map((c) => ({ value: c.id, label: c.name })) ?? []}
          />
        )}
        <TextField
          label={t('statement.month')}
          type="month"
          value={month}
          onChange={(e) => {
            const chosen = e.target.value
            setFrom(chosen ? `${chosen}-01` : '')
            // The day before the first of the next month.
            setTo(chosen ? addDays(`${addDays(`${chosen}-01`, 32).slice(0, 7)}-01`, -1) : '')
          }}
        />
        <TextField
          label={t('common_from')}
          type="date"
          value={from || statement.data?.from || ''}
          onChange={(e) => setFrom(e.target.value)}
        />
        <TextField
          label={t('common_to')}
          type="date"
          value={to || statement.data?.to || ''}
          onChange={(e) => setTo(e.target.value)}
        />
        <PrintButton />
      </div>
      <QueryView query={statement}>{(data) => <Sheet data={data} />}</QueryView>
    </main>
  )
}

function Sheet({ data }: { data: AccountStatement }) {
  const t = useT('ledger')
  const format = useFormat()
  const localName = useLocalName()
  const { account, seller } = data
  const money = (fils: number) => <bdi className="num">{format.amount(fils)}</bdi>
  return (
    <article className="grid gap-4">
      <header className="grid gap-1">
        <h1 className="text-xl font-bold">{t('statement.title')}</h1>
        <p className="font-semibold">{localName({ name: seller.legalName, nameAr: seller.legalNameAr })}</p>
        {seller.trn && <p className="text-sm">{t('statement.trn', { trn: seller.trn })}</p>}
      </header>
      <div>
        <p>{t('statement.to', { name: localName(account) })}</p>
        {account.address && <p className="text-sm">{account.address}</p>}
        {account.trn && <p className="text-sm">{t('statement.trn', { trn: account.trn })}</p>}
        <p className="text-sm">
          {t('statement.period', { from: format.date(data.from), to: format.date(data.to) })}
        </p>
      </div>
      <Table
        caption={t('statement.title')}
        rows={[
          {
            date: data.from,
            kind: 'brought' as const,
            number: '',
            amountFils: 0,
            balanceFils: data.openingFils,
          },
          ...data.lines,
        ].map((line, index) => ({ ...line, index }))}
        rowKey={(l) => String(l.index)}
        columns={[
          { key: 'date', header: t('date'), cell: (l) => format.date(l.date) },
          {
            key: 'what',
            header: t('what'),
            cell: (l) => (
              <span>
                {t(`statement.kind_${l.kind}`)} <bdi>{l.number}</bdi>
              </span>
            ),
          },
          {
            key: 'amount',
            header: t('amount'),
            align: 'end',
            cell: (l) => (l.kind === 'brought' ? '' : money(l.amountFils)),
          },
          { key: 'balance', header: t('statement.balance'), align: 'end', cell: (l) => money(l.balanceFils) },
        ]}
      />
      <p className="flex justify-between border-t border-black pt-2 text-lg font-bold">
        <span>{t('statement.due_now')}</span>
        <bdi className="num">{format.money(account.owedFils)}</bdi>
      </p>
      {account.overdueFils > 0 && (
        <p className="font-semibold">
          {t('statement.overdue', { amount: format.money(account.overdueFils) })}
        </p>
      )}
    </article>
  )
}
