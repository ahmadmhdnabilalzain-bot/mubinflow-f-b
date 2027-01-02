import { type Cheque, ledgerApi } from '@mubinflow/contracts'
import type { Fils } from '@mubinflow/core'
import { Plus } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  ExportButton,
  MoneyField,
  PrintButton,
  QueryView,
  Table,
  TextField,
  useErrorText,
} from '@/shared/ui'
import { todayDate } from './common.tsx'

const REFRESH = [ledgerApi.listCheques, ledgerApi.openBills]

export function Cheques() {
  const t = useT('ledger')
  const format = useFormat()
  const errorText = useErrorText('ledger')
  const query = useApi(ledgerApi.listCheques, { live: ['ledger'] })
  const [adding, setAdding] = useState(false)
  const [open, setOpen] = useState<Cheque | null>(null)
  const [date, setDate] = useState(todayDate)
  const settle = useAction(ledgerApi.settleCheque, { refreshes: REFRESH, onDone: () => setOpen(null) })
  const act = (action: 'clear' | 'bounce' | 'cancel') =>
    open && settle.mutate({ params: { id: open.id, action }, body: { date } })
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap gap-2">
        <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setAdding(true)}>
          {t('cheques.receive')}
        </Button>
        <ExportButton
          fileName={t('cheques.tab')}
          rows={query.data ?? []}
          columns={[
            { header: t('cheques.direction'), value: (c) => t(`cheques.${c.direction}`) },
            { header: t('pay.cheque_number'), value: (c) => c.number },
            { header: t('cheques.party'), value: (c) => c.party },
            { header: t('pay.cheque_date'), value: (c) => c.date, kind: 'date' },
            { header: t('amount'), value: (c) => c.amountFils, kind: 'money' },
            { header: t('cheques.status'), value: (c) => t(`cheques.status_${c.status}`) },
          ]}
        />
        <PrintButton />
      </div>
      <QueryView query={query}>
        {(items) =>
          items.length === 0 ? (
            <EmptyState title={t('cheques.empty')} body={t('cheques.empty_body')} />
          ) : (
            <Table
              caption={t('cheques.tab')}
              rows={items}
              rowKey={(c) => c.id}
              onOpen={setOpen}
              columns={[
                {
                  key: 'party',
                  header: t('cheques.party'),
                  cell: (c) => (
                    <span>
                      <span className="block font-medium">{c.party}</span>
                      <span className="block text-sm text-ink-soft">
                        {t(`cheques.${c.direction}`)} {c.number ? `· ${c.number}` : ''}
                      </span>
                    </span>
                  ),
                },
                { key: 'date', header: t('pay.cheque_date'), cell: (c) => format.date(c.date) },
                {
                  key: 'status',
                  header: t('cheques.status'),
                  optional: true,
                  cell: (c) => (
                    <Badge
                      tone={c.status === 'cleared' ? 'good' : c.status === 'bounced' ? 'warn' : 'neutral'}
                    >
                      {t(`cheques.status_${c.status}`)}
                    </Badge>
                  ),
                },
                { key: 'amount', header: t('amount'), align: 'end', cell: (c) => format.money(c.amountFils) },
              ]}
            />
          )
        }
      </QueryView>
      {open && (
        <Dialog
          open
          onClose={() => setOpen(null)}
          title={`${open.party} · ${format.money(open.amountFils)}`}
          footer={
            open.status === 'pending' ? (
              <>
                <Button variant="quiet" onClick={() => act('cancel')}>
                  {t('cheques.cancel')}
                </Button>
                <Button variant="secondary" onClick={() => act('bounce')}>
                  {t('cheques.bounce')}
                </Button>
                <Button busy={settle.isPending} onClick={() => act('clear')}>
                  {t('cheques.clear')}
                </Button>
              </>
            ) : undefined
          }
        >
          {open.status === 'pending' ? (
            <div className="grid gap-3">
              <p>{t('cheques.what_happened')}</p>
              <TextField
                label={t('cheques.happened_on')}
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
              {settle.error && (
                <p role="alert" className="text-danger">
                  {errorText(settle.error)}
                </p>
              )}
            </div>
          ) : (
            <p>{t(`cheques.status_${open.status}`)}</p>
          )}
        </Dialog>
      )}
      {adding && <Receive onClose={() => setAdding(false)} />}
    </div>
  )
}

function Receive({ onClose }: { onClose: () => void }) {
  const t = useT('ledger')
  const errorText = useErrorText('ledger')
  const { branch } = useSession()
  const [party, setParty] = useState('')
  const [number, setNumber] = useState('')
  const [bankName, setBankName] = useState('')
  const [date, setDate] = useState(todayDate)
  const [amount, setAmount] = useState<Fils | null>(null)
  const save = useAction(ledgerApi.receiveCheque, { refreshes: REFRESH, onDone: onClose })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    save.mutate({
      body: { party, number, bankName: bankName || null, date, amountFils: amount ?? 0, branchId: branch.id },
    })
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('cheques.receive')}
      footer={
        <Button
          type="submit"
          form="cheque"
          busy={save.isPending}
          disabled={!party.trim() || !number.trim() || !amount || amount <= 0}
        >
          {t('common:save')}
        </Button>
      }
    >
      <form id="cheque" onSubmit={submit} className="grid gap-4">
        <TextField label={t('cheques.from_who')} value={party} onChange={(e) => setParty(e.target.value)} />
        <MoneyField label={t('amount')} value={amount} onChange={setAmount} />
        <TextField
          label={t('pay.cheque_number')}
          dir="ltr"
          value={number}
          onChange={(e) => setNumber(e.target.value)}
        />
        <TextField
          label={t('pay.cheque_date')}
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
        <TextField label={t('cheques.bank')} value={bankName} onChange={(e) => setBankName(e.target.value)} />
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
      </form>
    </Dialog>
  )
}
