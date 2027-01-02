import { ledgerApi, type StatementRow, type Statements } from '@mubinflow/contracts'
import { useState } from 'react'
import { EntitySelect, useLegalEntities } from '@/entities/legal-entity'
import { useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { EmptyState, ExportButton, QueryView, Table } from '@/shared/ui'
import { Behind } from './behind.tsx'

type Kind = 'pl' | 'balance' | 'trial' | 'flow'

export function Statement({
  kind,
  from,
  to,
  branchId,
  drill = false,
}: {
  kind: Kind
  from: string
  to: string
  branchId: string
  /** Lines open into their entries. Not on paper. */
  drill?: boolean
}) {
  const t = useT('ledger')
  const [entityId, setEntityId] = useState('')
  const query = useApi(ledgerApi.statements, {
    query: { from, to, ...(branchId ? { branchId } : {}), ...(entityId ? { entityId } : {}) },
    live: ['ledger'],
    keepPrevious: true,
  })
  const { several } = useLegalEntities()
  return (
    <div className="grid gap-3">
      {several && (
        <div className="sm:w-1/3" data-no-print>
          <EntitySelect value={entityId} onChange={setEntityId} all={t('books.all_companies')} />
        </div>
      )}
      <QueryView query={query}>
        {(data) => (
          <View
            kind={kind}
            data={data}
            open={!drill || entityId ? null : { from, to, ...(branchId ? { branchId } : {}) }}
          />
        )}
      </QueryView>
    </div>
  )
}

function View({
  kind,
  data,
  open,
}: {
  kind: Kind
  data: Statements
  /** What an income or expense line opens into. Null where the entries cannot be told apart. */
  open: { from: string; to: string; branchId?: string } | null
}) {
  const [behind, setBehind] = useState<{ accountId: string; label: string; fils: number } | null>(null)
  const t = useT('ledger')
  const format = useFormat()
  const name = useLocalName()

  if (kind === 'trial') {
    const total = (key: 'debitFils' | 'creditFils') => data.trialBalance.reduce((s, r) => s + r[key], 0)
    if (data.trialBalance.length === 0) return <EmptyState title={t('books.empty')} />
    return (
      <div className="grid gap-3">
        <div>
          <ExportButton
            fileName={t('books.trial')}
            rows={data.trialBalance}
            columns={[
              { header: t('books.code'), value: (r) => r.code },
              { header: t('account'), value: name },
              { header: t('books.debit'), value: (r) => r.debitFils, kind: 'money' },
              { header: t('books.credit'), value: (r) => r.creditFils, kind: 'money' },
            ]}
          />
        </div>
        <Table
          caption={t('books.trial')}
          rows={data.trialBalance}
          rowKey={(r) => r.accountId}
          columns={[
            { key: 'account', header: t('account'), cell: (r) => `${r.code} ${name(r)}` },
            {
              key: 'debit',
              header: t('books.debit'),
              align: 'end',
              cell: (r) => (r.debitFils ? format.amount(r.debitFils) : ''),
            },
            {
              key: 'credit',
              header: t('books.credit'),
              align: 'end',
              cell: (r) => (r.creditFils ? format.amount(r.creditFils) : ''),
            },
          ]}
        />
        <p className="flex justify-end gap-6 font-semibold">
          <span>
            {t('books.debit')} <span className="num">{format.amount(total('debitFils'))}</span>
          </span>
          <span>
            {t('books.credit')} <span className="num">{format.amount(total('creditFils'))}</span>
          </span>
        </p>
      </div>
    )
  }

  const sections: {
    title: string
    rows: { label: string; fils: number; accountId?: string }[]
    total?: number
  }[] = []
  const pick = (rows: StatementRow[], type: StatementRow['type']) =>
    rows
      .filter((r) => r.type === type)
      .map((r) => ({ label: name(r), fils: r.amountFils, accountId: r.accountId }))
  const sum = (rows: { fils: number }[]) => rows.reduce((s, r) => s + r.fils, 0)
  if (kind === 'pl') {
    for (const type of ['income', 'expense'] as const) {
      const rows = pick(data.profitAndLoss, type)
      sections.push({ title: t(`books.type_${type}`), rows, total: sum(rows) })
    }
    sections.push({ title: t('books.profit'), rows: [], total: data.profitFils })
  } else if (kind === 'balance') {
    const assets = pick(data.balanceSheet, 'asset')
    const liabilities = pick(data.balanceSheet, 'liability')
    const equity = [
      ...pick(data.balanceSheet, 'equity'),
      { label: t('books.earnings'), fils: data.earningsFils },
    ]
    sections.push(
      { title: t('books.type_asset'), rows: assets, total: sum(assets) },
      { title: t('books.type_liability'), rows: liabilities, total: sum(liabilities) },
      { title: t('books.type_equity'), rows: equity, total: sum(equity) },
    )
  } else {
    const { openingFils, closingFils, rows } = data.cashFlow
    sections.push(
      { title: t('books.opening'), rows: [], total: openingFils },
      {
        title: t('books.movements'),
        rows: rows.map((r) => ({ label: t(`source.${r.sourceType}`), fils: r.amountFils })),
      },
      { title: t('books.closing'), rows: [], total: closingFils },
    )
  }
  const flat = sections.flatMap((s) => [
    ...s.rows.map((r) => ({ section: s.title, label: r.label, fils: r.fils })),
    ...(s.total === undefined ? [] : [{ section: s.title, label: t('books.total'), fils: s.total }]),
  ])
  return (
    <div className="grid gap-3 lg:max-w-2xl">
      <div>
        <ExportButton
          fileName={t(`books.${kind}`)}
          rows={flat}
          columns={[
            { header: t('books.section'), value: (r) => r.section },
            { header: t('account'), value: (r) => r.label },
            { header: t('amount'), value: (r) => r.fils, kind: 'money' },
          ]}
        />
      </div>
      {sections.map((s) => (
        <section key={s.title} className="rounded-card border border-line bg-surface">
          <h2 className="flex justify-between gap-3 px-5 py-3 font-semibold">
            <span>{s.title}</span>
            {s.total !== undefined && <bdi className="num">{format.money(s.total)}</bdi>}
          </h2>
          {s.rows.length > 0 && (
            <dl className="border-t border-line px-5 py-2">
              {s.rows.map((r) => (
                <div key={r.label} className="flex justify-between gap-3 py-1">
                  <dt>{r.label}</dt>
                  <dd>
                    {kind === 'pl' && open && r.accountId ? (
                      <button
                        type="button"
                        className="num text-brand underline"
                        aria-label={t('books.why', { account: r.label, amount: format.money(r.fils) })}
                        onClick={() =>
                          setBehind({ accountId: r.accountId as string, label: r.label, fils: r.fils })
                        }
                      >
                        <bdi>{format.amount(r.fils)}</bdi>
                      </button>
                    ) : (
                      <bdi className="num">{format.amount(r.fils)}</bdi>
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </section>
      ))}
      {behind && open && (
        <Behind
          title={behind.label}
          query={{ ...open, accountId: behind.accountId }}
          figureFils={behind.fils}
          onClose={() => setBehind(null)}
        />
      )}
    </div>
  )
}
