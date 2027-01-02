import { peopleApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { thisMonth, useMonthName } from '@/features/people/common'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Badge, Button, EmptyState, QueryView, Table, TextField, useErrorText } from '@/shared/ui'

export const STATUS_TONE = { draft: 'warn', approved: 'info', paid: 'good' } as const

export function Months({ onOpen }: { onOpen: (id: string) => void }) {
  const t = useT('people')
  const format = useFormat()
  const monthName = useMonthName()
  const errorText = useErrorText('people')
  const [month, setMonth] = useState(thisMonth)
  const payrolls = useApi(peopleApi.listPayrolls, { live: ['people.payroll'] })
  const prepare = useAction(peopleApi.preparePayroll, {
    refreshes: [peopleApi.listPayrolls, peopleApi.getPayroll],
    onDone: (p) => onOpen(p.id),
  })
  return (
    <div className="grid gap-4">
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          prepare.mutate({ body: { month } })
        }}
      >
        <TextField
          label={t('payroll.month')}
          type="month"
          max={thisMonth()}
          value={month}
          onChange={(e) => setMonth(e.target.value)}
        />
        <Button type="submit" busy={prepare.isPending} disabled={!month}>
          {t('payroll.prepare')}
        </Button>
      </form>
      {prepare.error && (
        <p role="alert" className="text-danger">
          {errorText(prepare.error)}
        </p>
      )}
      <QueryView query={payrolls}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState title={t('payroll.none')} body={t('payroll.noneBody')} />
          ) : (
            <Table
              caption={t('payroll.months')}
              rows={rows}
              rowKey={(r) => r.id}
              onOpen={(r) => onOpen(r.id)}
              columns={[
                { key: 'month', header: t('payroll.month'), cell: (r) => monthName(r.month) },
                {
                  key: 'people',
                  header: t('payroll.people'),
                  cell: (r) => format.number(r.staffCount),
                  align: 'end',
                  optional: true,
                },
                { key: 'net', header: t('payroll.net'), cell: (r) => format.money(r.netFils), align: 'end' },
                {
                  key: 'due',
                  header: t('att.state'),
                  cell: (r) => <Badge tone={STATUS_TONE[r.status]}>{t(`payroll.status.${r.status}`)}</Badge>,
                },
              ]}
            />
          )
        }
      </QueryView>
    </div>
  )
}
