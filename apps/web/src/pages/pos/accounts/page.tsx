import { ledgerApi, paymentsApi } from '@mubinflow/contracts'
import { type Fils, newId } from '@mubinflow/core'
import { useState } from 'react'
import { TillHeader } from '@/features/payments/till-header.tsx'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Button,
  Dialog,
  EmptyState,
  MoneyField,
  QueryView,
  ScreenBody,
  useErrorText,
  useToast,
} from '@/shared/ui'

interface Choice {
  id: string
  name: string
  nameAr: string | null
  owedFils: number
}

/** A company that pays later brings money to the counter. */
export default function TillAccountsPage() {
  const t = useT('payments')
  const format = useFormat()
  const localName = useLocalName()
  const [chosen, setChosen] = useState<Choice | null>(null)
  const query = useApi(ledgerApi.houseAccountChoices, { live: ['ledger'] })
  return (
    <div className="flex h-full flex-col">
      <TillHeader title={t('accounts.title')} />
      <ScreenBody className="p-3 sm:p-4">
        <div className="mx-auto grid max-w-2xl gap-4">
          <QueryView query={query}>
            {(accounts) =>
              accounts.length === 0 ? (
                <EmptyState title={t('accounts.empty')} body={t('accounts.empty_body')} />
              ) : (
                <ul className="grid gap-2">
                  {accounts.map((a) => (
                    <li key={a.id}>
                      <button
                        type="button"
                        disabled={a.owedFils <= 0}
                        onClick={() => setChosen(a)}
                        className="flex min-h-14 w-full items-center justify-between gap-3 rounded-card border border-line bg-surface px-4 text-start text-lg disabled:text-ink-soft"
                      >
                        <span className="font-medium">{localName(a)}</span>
                        <bdi>
                          {a.owedFils > 0
                            ? t('accounts.owes', { amount: format.money(a.owedFils) })
                            : t('accounts.nothing_owed')}
                        </bdi>
                      </button>
                    </li>
                  ))}
                </ul>
              )
            }
          </QueryView>
        </div>
      </ScreenBody>
      {chosen && <Collect account={chosen} onClose={() => setChosen(null)} />}
    </div>
  )
}

function Collect({ account, onClose }: { account: Choice; onClose: () => void }) {
  const t = useT('payments')
  const format = useFormat()
  const localName = useLocalName()
  const toast = useToast()
  const errorText = useErrorText('payments')
  const [paymentId] = useState(newId)
  const [amount, setAmount] = useState<Fils | null>(account.owedFils)
  const collect = useAction(paymentsApi.collectAccount, {
    refreshes: [ledgerApi.houseAccountChoices, paymentsApi.till],
    onDone: () => {
      toast('done', t('accounts.taken'))
      onClose()
    },
  })
  return (
    <Dialog open onClose={onClose} title={localName(account)} description={t('accounts.pays_oldest')}>
      <div className="grid gap-3">
        <MoneyField label={t('accounts.amount')} value={amount} onChange={setAmount} />
        {(['cash', 'card', 'bank_transfer'] as const).map((method) => (
          <Button
            key={method}
            size="lg"
            variant={method === 'cash' ? 'primary' : 'secondary'}
            busy={collect.isPending}
            disabled={!amount || amount <= 0}
            onClick={() =>
              collect.mutate({
                params: { id: account.id },
                body: { paymentId, method, amountFils: amount ?? 0 },
              })
            }
          >
            {t('accounts.take', { method: t(`method.${method}`), amount: format.money(amount ?? 0) })}
          </Button>
        ))}
        {collect.error && (
          <p role="alert" className="text-danger">
            {errorText(collect.error)}
          </p>
        )}
      </div>
    </Dialog>
  )
}
