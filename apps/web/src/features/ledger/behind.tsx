import { type LedgerLine, ledgerApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { call, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Dialog, ExportButton, QueryView, ShownOf } from '@/shared/ui'
import { useMemoText } from './common.tsx'

/** As many as the endpoint gives at once. */
const ALL = 100_000

/** The entries of the books behind one figure. What does not fit in the list is still added up. */
export function Behind({
  title,
  query,
  figureFils,
  onClose,
}: {
  title: string
  query: {
    from: string
    to: string
    branchId?: string
    brandId?: string
    group?: 'sales' | 'food' | 'staff' | 'other' | 'cash'
    accountId?: string
  }
  /** The figure that was opened. */
  figureFils: number
  onClose: () => void
}) {
  const [limit, setLimit] = useState<number>()
  const lines = useApi(ledgerApi.lines, {
    query: { ...query, ...(limit ? { limit } : {}) },
    keepPrevious: true,
  })
  return (
    <Dialog open onClose={onClose} kind="panel" title={title}>
      <QueryView query={lines}>
        {(found) => (
          <>
            <Lines
              title={title}
              lines={found.items}
              more={found.total > found.items.length}
              figureFils={figureFils}
              all={async () => (await call(ledgerApi.lines, { query: { ...query, limit: ALL } })).items}
            />
            <ShownOf shown={found.items.length} total={found.total} onAll={() => setLimit(ALL)} />
          </>
        )}
      </QueryView>
    </Dialog>
  )
}

function Lines({
  title,
  lines,
  more,
  figureFils,
  all,
}: {
  title: string
  lines: LedgerLine[]
  /** There are lines beyond these: no rest can be worked out from them. */
  more: boolean
  figureFils: number
  all: () => Promise<LedgerLine[]>
}) {
  const t = useT('ledger')
  const format = useFormat()
  const name = useLocalName()
  const memo = useMemoText()
  if (lines.length === 0) return <p className="text-ink-soft">{t('profit.no_lines')}</p>
  const rest = more ? 0 : figureFils - lines.reduce((sum, l) => sum + l.amountFils, 0)
  return (
    <div className="grid gap-3">
      <div>
        <ExportButton
          fileName={title}
          rows={lines}
          all={all}
          columns={[
            { header: t('date'), value: (l) => l.date, kind: 'date' },
            { header: t('account'), value: (l) => name({ name: l.accountName, nameAr: l.accountNameAr }) },
            { header: t('what'), value: memo },
            { header: t('amount'), value: (l) => l.amountFils, kind: 'money' },
          ]}
        />
      </div>
      <ul className="divide-y divide-line">
        {lines.map((l, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: an entry can have equal lines
          <li key={i} className="flex justify-between gap-3 py-2.5">
            <span>
              <span className="block">{memo(l)}</span>
              <span className="block text-sm text-ink-soft">
                {format.date(l.date)} · {name({ name: l.accountName, nameAr: l.accountNameAr })}
              </span>
            </span>
            <span className="num">{format.money(l.amountFils)}</span>
          </li>
        ))}
      </ul>
      {rest !== 0 && (
        <p className="flex justify-between gap-3 border-t border-line pt-2 text-ink-soft">
          <span>{t('profit.older_lines')}</span>
          <span className="num">{format.money(rest)}</span>
        </p>
      )}
      <p className="flex justify-between gap-3 border-t-2 border-line pt-2 font-semibold">
        <span>{title}</span>
        <span className="num">{format.money(figureFils)}</span>
      </p>
    </div>
  )
}
