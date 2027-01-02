import { peopleApi } from '@mubinflow/contracts'
import type { Fils } from '@mubinflow/core'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { today } from '@/features/people/common'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Button,
  Card,
  EmptyState,
  ExportButton,
  MoneyField,
  QueryView,
  SelectField,
  Table,
  TextField,
  useErrorText,
} from '@/shared/ui'

export function Advances() {
  const t = useT('people')
  const localName = useLocalName()
  const format = useFormat()
  const errorText = useErrorText('people')
  const { can } = useSession()
  const [staffId, setStaff] = useState('')
  const [amount, setAmount] = useState<Fils | null>(null)
  const [paidOn, setPaidOn] = useState(today)
  const [months, setMonths] = useState(1)
  const staff = useApi(peopleApi.listStaff)
  const list = useApi(peopleApi.listAdvances, { live: ['people.payroll'] })
  const give = useAction(peopleApi.giveAdvance, {
    refreshes: [peopleApi.listAdvances],
    onDone: () => setAmount(null),
  })
  return (
    <div className="grid gap-4">
      {can('people.manage_pay') && (
        <Card>
          <form
            className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_10rem_11rem_10rem_auto]"
            onSubmit={(e) => {
              e.preventDefault()
              if (amount) give.mutate({ body: { staffId, amountFils: amount, paidOn, months } })
            }}
          >
            <SelectField
              label={t('payroll.who')}
              placeholder={t('leave.choose')}
              value={staffId}
              onChange={(e) => setStaff(e.target.value)}
              options={(staff.data ?? [])
                .filter((s) => !s.endDate)
                .map((s) => ({ value: s.id, label: localName(s) }))}
            />
            <MoneyField label={t('payroll.advanceAmount')} value={amount} onChange={setAmount} />
            <TextField
              label={t('payroll.advanceDate')}
              type="date"
              max={today()}
              value={paidOn}
              onChange={(e) => setPaidOn(e.target.value)}
            />
            <TextField
              label={t('payroll.advanceMonths')}
              type="number"
              inputMode="numeric"
              min={1}
              max={36}
              value={months}
              onChange={(e) => setMonths(Number(e.target.value))}
            />
            <Button
              type="submit"
              busy={give.isPending}
              disabled={!staffId || !amount || amount < 100 || months < 1}
            >
              {t('payroll.giveAdvance')}
            </Button>
          </form>
          {give.error && (
            <p role="alert" className="mt-3 text-danger">
              {errorText(give.error)}
            </p>
          )}
        </Card>
      )}
      <QueryView query={list}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState title={t('payroll.noAdvances')} />
          ) : (
            <>
              <div className="flex justify-end">
                <ExportButton
                  fileName="advances"
                  rows={rows}
                  columns={[
                    { header: t('payroll.who'), value: (r) => localName(r) },
                    { header: t('payroll.advanceDate'), kind: 'date', value: (r) => r.paidOn },
                    { header: t('payroll.advanceAmount'), kind: 'money', value: (r) => r.amountFils },
                    { header: t('payroll.advanceLeft'), kind: 'money', value: (r) => r.leftFils },
                  ]}
                />
              </div>
              <Table
                caption={t('payroll.advances')}
                rows={rows}
                rowKey={(r) => r.id}
                columns={[
                  { key: 'name', header: t('payroll.who'), cell: localName },
                  {
                    key: 'date',
                    header: t('payroll.advanceDate'),
                    cell: (r) => format.date(r.paidOn),
                    optional: true,
                  },
                  {
                    key: 'amount',
                    header: t('payroll.advanceAmount'),
                    cell: (r) => format.amount(r.amountFils),
                    align: 'end',
                  },
                  {
                    key: 'left',
                    header: t('payroll.advanceLeft'),
                    cell: (r) => format.amount(r.leftFils),
                    align: 'end',
                  },
                ]}
              />
            </>
          )
        }
      </QueryView>
    </div>
  )
}
