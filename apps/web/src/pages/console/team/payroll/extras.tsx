import { ADJUSTMENT_KINDS, peopleApi } from '@mubinflow/contracts'
import type { Fils } from '@mubinflow/core'
import { Trash2 } from 'lucide-react'
import { useState } from 'react'
import { thisMonth } from '@/features/people/common'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Button,
  Card,
  EmptyState,
  IconButton,
  MoneyField,
  QueryView,
  SelectField,
  Table,
  TextField,
  useErrorText,
} from '@/shared/ui'

/** Bonuses and deductions that go into one month's payroll. */
export function Extras() {
  const t = useT('people')
  const localName = useLocalName()
  const format = useFormat()
  const errorText = useErrorText('people')
  const [month, setMonth] = useState(thisMonth)
  const [staffId, setStaff] = useState('')
  const [kind, setKind] = useState<(typeof ADJUSTMENT_KINDS)[number]>('bonus')
  const [amount, setAmount] = useState<Fils | null>(null)
  const [note, setNote] = useState('')
  const staff = useApi(peopleApi.listStaff)
  const list = useApi(peopleApi.listAdjustments, { query: { month }, live: ['people.payroll'] })
  const refreshes = [peopleApi.listAdjustments, peopleApi.getPayroll]
  const add = useAction(peopleApi.addAdjustment, {
    refreshes,
    onDone: () => {
      setAmount(null)
      setNote('')
    },
  })
  const remove = useAction(peopleApi.removeAdjustment, { refreshes })
  const error = add.error ?? remove.error
  return (
    <div className="grid gap-4">
      <TextField
        className="max-w-60"
        label={t('payroll.month')}
        type="month"
        value={month}
        onChange={(e) => e.target.value && setMonth(e.target.value)}
      />
      <Card>
        <form
          className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_9rem_1.5fr_auto]"
          onSubmit={(e) => {
            e.preventDefault()
            if (amount) add.mutate({ body: { staffId, month, kind, amountFils: amount, note } })
          }}
        >
          <SelectField
            label={t('payroll.who')}
            placeholder={t('leave.choose')}
            value={staffId}
            onChange={(e) => setStaff(e.target.value)}
            options={(staff.data ?? []).map((s) => ({ value: s.id, label: localName(s) }))}
          />
          <SelectField
            label={t('payroll.what')}
            value={kind}
            onChange={(e) => setKind(e.target.value as typeof kind)}
            options={ADJUSTMENT_KINDS.map((k) => ({ value: k, label: t(`item.${k}`) }))}
          />
          <MoneyField label={t('payroll.amount')} value={amount} onChange={setAmount} />
          <TextField label={t('payroll.note')} value={note} onChange={(e) => setNote(e.target.value)} />
          <Button
            type="submit"
            busy={add.isPending}
            disabled={!staffId || !amount || amount < 0 || !note.trim()}
          >
            {t('payroll.addExtra')}
          </Button>
        </form>
        {error && (
          <p role="alert" className="mt-3 text-danger">
            {errorText(error)}
          </p>
        )}
      </Card>
      <QueryView query={list}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState title={t('payroll.noExtras')} />
          ) : (
            <Table
              caption={t('payroll.extras')}
              rows={rows}
              rowKey={(r) => r.id}
              columns={[
                { key: 'name', header: t('payroll.who'), cell: localName },
                { key: 'kind', header: t('payroll.what'), cell: (r) => t(`item.${r.kind}`) },
                { key: 'note', header: t('payroll.note'), cell: (r) => r.note, optional: true },
                {
                  key: 'amount',
                  header: t('payroll.amount'),
                  cell: (r) => format.amount(r.amountFils),
                  align: 'end',
                },
                {
                  key: 'remove',
                  header: '',
                  align: 'end',
                  cell: (r) => (
                    <IconButton
                      label={t('payroll.remove')}
                      size="sm"
                      onClick={() => remove.mutate({ params: { id: r.id } })}
                    >
                      <Trash2 className="size-4" aria-hidden />
                    </IconButton>
                  ),
                },
              ]}
            />
          )
        }
      </QueryView>
    </div>
  )
}
