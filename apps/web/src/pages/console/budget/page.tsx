import { ledgerApi } from '@mubinflow/contracts'
import type { Fils } from '@mubinflow/core'
import { type FormEvent, useState } from 'react'
import type { z } from 'zod'
import { useSession } from '@/entities/session'
import { BranchFilter, todayDate, useStartBranch } from '@/features/ledger/common'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Button,
  Card,
  ExportButton,
  MoneyField,
  PageHeader,
  PrintButton,
  QueryView,
  TextField,
  useToast,
} from '@/shared/ui'

type Row = { group: 'sales' | 'food' | 'staff' | 'other'; budgetFils: number | null; actualFils: number }

export default function BudgetPage() {
  const t = useT('ledger')
  const [month, setMonth] = useState(() => todayDate().slice(0, 7))
  const [branchId, setBranchId] = useState(useStartBranch())
  const query = useApi(ledgerApi.budget, {
    query: { month, ...(branchId ? { branchId } : {}) },
    live: ['ledger'],
  })
  return (
    <>
      <PageHeader title={t('budget.title')} intro={t('budget.intro')} actions={<PrintButton />} />
      <div className="mb-4 flex flex-wrap gap-3" data-no-print>
        <div className="w-48">
          <TextField
            label={t('budget.month')}
            type="month"
            value={month}
            onChange={(e) => e.target.value && setMonth(e.target.value)}
          />
        </div>
        <div className="w-48">
          <BranchFilter value={branchId} onChange={setBranchId} />
        </div>
      </div>
      <QueryView query={query}>
        {(rows) => <Budget key={`${month}:${branchId}`} rows={rows} month={month} branchId={branchId} />}
      </QueryView>
    </>
  )
}

function Budget({ rows, month, branchId }: { rows: Row[]; month: string; branchId: string }) {
  const t = useT('ledger')
  const format = useFormat()
  const toast = useToast()
  const may = useSession().can('ledger.manage')
  const [draft, setDraft] = useState<Record<string, Fils | null>>(() =>
    Object.fromEntries(rows.map((r) => [r.group, r.budgetFils])),
  )
  const save = useAction(ledgerApi.saveBudget, {
    refreshes: [ledgerApi.budget],
    onDone: () => toast('done', t('common:saved')),
  })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const body: z.input<(typeof ledgerApi.saveBudget)['body'] & z.ZodType> = {
      month,
      branchId: branchId || null,
      rows: rows.map((r) => ({ group: r.group, amountFils: draft[r.group] ?? null })),
    }
    save.mutate({ body })
  }
  const against = (row: Row) => {
    if (row.budgetFils === null) return t('budget.no_budget')
    const difference = row.actualFils - row.budgetFils
    return t(difference > 0 ? 'budget.above' : 'budget.below', { amount: format.money(Math.abs(difference)) })
  }
  return (
    <form onSubmit={submit} className="grid gap-4 lg:max-w-3xl">
      {rows.map((row) => (
        <Card key={row.group} title={t(`profit.group_${row.group}`)}>
          <div className="grid items-end gap-3 sm:grid-cols-2">
            {may ? (
              <MoneyField
                label={t('budget.planned')}
                value={draft[row.group] ?? null}
                onChange={(v) => setDraft((d) => ({ ...d, [row.group]: v }))}
              />
            ) : (
              <p>
                {t('budget.planned')}: {row.budgetFils === null ? '' : format.money(row.budgetFils)}
              </p>
            )}
            <div>
              <p className="text-sm text-ink-soft">{t('budget.actual')}</p>
              <p className="text-xl font-semibold num">{format.money(row.actualFils)}</p>
              <p className="text-sm text-ink-soft">{against(row)}</p>
            </div>
          </div>
        </Card>
      ))}
      <div className="flex flex-wrap gap-2">
        {may && (
          <Button type="submit" busy={save.isPending}>
            {t('budget.save')}
          </Button>
        )}
        <ExportButton
          fileName={`budget-${month}`}
          rows={rows}
          columns={[
            { header: t('what'), value: (r) => t(`profit.group_${r.group}`) },
            { header: t('budget.planned'), value: (r) => r.budgetFils, kind: 'money' },
            { header: t('budget.actual'), value: (r) => r.actualFils, kind: 'money' },
          ]}
        />
      </div>
    </form>
  )
}
