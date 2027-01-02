import { ledgerApi } from '@mubinflow/contracts'
import type { Fils } from '@mubinflow/core'
import { ArrowRightLeft } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Button,
  Dialog,
  MoneyField,
  QueryView,
  SelectField,
  Table,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'
import { todayDate } from './common.tsx'

export function MoneyPlaces() {
  const t = useT('ledger')
  const format = useFormat()
  const name = useLocalName()
  const [moving, setMoving] = useState(false)
  const query = useApi(ledgerApi.money, { live: ['ledger'] })
  return (
    <div className="grid gap-3">
      <p className="text-ink-soft">{t('places.intro')}</p>
      <div>
        <Button icon={<ArrowRightLeft className="size-4" aria-hidden />} onClick={() => setMoving(true)}>
          {t('places.move')}
        </Button>
      </div>
      <QueryView query={query}>
        {(items) => (
          <Table
            caption={t('places.tab')}
            rows={items}
            rowKey={(a) => a.accountId}
            columns={[
              { key: 'name', header: t('account'), cell: (a) => name(a) },
              {
                key: 'balance',
                header: t('places.balance'),
                align: 'end',
                cell: (a) => <bdi>{format.money(a.balanceFils)}</bdi>,
              },
            ]}
          />
        )}
      </QueryView>
      {moving && <Transfer onClose={() => setMoving(false)} />}
    </div>
  )
}

function Transfer({ onClose }: { onClose: () => void }) {
  const t = useT('ledger')
  const name = useLocalName()
  const toast = useToast()
  const errorText = useErrorText('ledger')
  const { branch } = useSession()
  const accounts = useApi(ledgerApi.accounts)
  const choices = (accounts.data ?? []).filter(
    (a) => a.money || ['cash_other', 'owner_capital', 'owner_drawings'].includes(a.key ?? ''),
  )
  const [fromId, setFrom] = useState('')
  const [toId, setTo] = useState('')
  const [amount, setAmount] = useState<Fils | null>(null)
  const [date, setDate] = useState(todayDate)
  const move = useAction(ledgerApi.transfer, {
    refreshes: [ledgerApi.money],
    onDone: () => {
      toast('done', t('places.moved'))
      onClose()
    },
  })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    move.mutate({
      body: { date, fromAccountId: fromId, toAccountId: toId, amountFils: amount ?? 0, branchId: branch.id },
    })
  }
  const options = choices.map((a) => ({ value: a.id, label: name(a) }))
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('places.move')}
      footer={
        <Button
          type="submit"
          form="transfer"
          busy={move.isPending}
          disabled={!fromId || !toId || !amount || amount <= 0}
        >
          {t('places.move')}
        </Button>
      }
    >
      <form id="transfer" onSubmit={submit} className="grid gap-4">
        <SelectField
          label={t('places.from')}
          placeholder={t('choose')}
          value={fromId}
          onChange={(e) => setFrom(e.target.value)}
          options={options}
        />
        <SelectField
          label={t('places.to')}
          placeholder={t('choose')}
          value={toId}
          onChange={(e) => setTo(e.target.value)}
          options={options}
        />
        <MoneyField label={t('amount')} value={amount} onChange={setAmount} />
        <TextField label={t('date')} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        {move.error && (
          <p role="alert" className="text-danger">
            {errorText(move.error)}
          </p>
        )}
      </form>
    </Dialog>
  )
}
