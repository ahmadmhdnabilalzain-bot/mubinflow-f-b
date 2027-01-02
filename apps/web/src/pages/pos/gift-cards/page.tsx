import { paymentsApi, type ValueSale } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { useState } from 'react'
import { useHasFeature } from '@/entities/account'
import { ItemChoice } from '@/features/guests/item-choice'
import { GuestSearch } from '@/features/guests/parts'
import { Code } from '@/features/payments/code.tsx'
import { TillHeader } from '@/features/payments/till-header.tsx'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Button,
  Dialog,
  EmptyState,
  MoneyField,
  QueryView,
  SelectField,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'
import { LostCode } from './lost-code.tsx'

const REFRESH = [paymentsApi.valueSales, paymentsApi.till]
const METHODS = ['cash', 'card', 'bank_transfer'] as const
const KINDS = ['gift_card', 'store_credit', 'pass'] as const

/** Sells gift cards and paid credit: the money first, then the code for the buyer. */
export default function GiftCardsPage() {
  const t = useT('payments')
  const format = useFormat()
  const sales = useApi(paymentsApi.valueSales, { live: ['payments', 'guests'] })
  const [back, setBack] = useState<ValueSale | null>(null)
  return (
    <div className="flex h-full flex-col">
      <TillHeader title={t('cards.title')} />
      <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">
        <div className="mx-auto grid max-w-2xl gap-4">
          <Sell />
          <LostCode />
          <QueryView query={sales}>
            {(list) =>
              list.length === 0 ? (
                <EmptyState title={t('cards.none')} body={t('cards.none_hint')} />
              ) : (
                <ul className="grid gap-2" aria-label={t('cards.sold')}>
                  {list.map((sale) => (
                    <li
                      key={sale.paymentId}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-line bg-surface p-3"
                    >
                      <div>
                        <p className="font-semibold">
                          {t(`cards.kind.${sale.kind}`)} <bdi dir="ltr">…{sale.codeEnd}</bdi> ·{' '}
                          <span className="num">{format.money(sale.amountFils)}</span>
                        </p>
                        <p className="text-sm text-ink-soft">
                          {format.dateTime(sale.takenAt)} · {t(`method.${sale.method}`)}
                          {sale.guestName ? ` · ${sale.guestName}` : ''} ·{' '}
                          {t('cards.left', { amount: format.money(sale.leftFils) })}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <PrintReceipt paymentId={sale.paymentId} />
                        {sale.leftFils > 0 && (
                          <Button size="lg" variant="secondary" onClick={() => setBack(sale)}>
                            {t('cards.give_back')}
                          </Button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )
            }
          </QueryView>
        </div>
      </div>
      {back && <Return sale={back} onClose={() => setBack(null)} />}
    </div>
  )
}

/** On the receipt printer. Where none is set up, the browser prints what is on the screen. */
function PrintReceipt({ paymentId }: { paymentId: string }) {
  const t = useT('payments')
  const toast = useToast()
  const errorText = useErrorText('payments')
  const print = useAction(paymentsApi.printValueSale)
  return (
    <Button
      size="lg"
      variant="secondary"
      busy={print.isPending}
      onClick={() =>
        print.mutate(
          { params: { id: paymentId }, body: {} },
          {
            onSuccess: (r) => {
              if (r.jobIds.length === 0) window.print()
            },
            onError: (e) => toast('error', errorText(e)),
          },
        )
      }
    >
      {t('cards.print')}
    </Button>
  )
}

function Sell() {
  const t = useT('payments')
  const toast = useToast()
  const errorText = useErrorText('payments')
  const format = useFormat()
  const [kind, setKind] = useState<(typeof KINDS)[number]>('gift_card')
  const [amount, setAmount] = useState<number | null>(null)
  const [method, setMethod] = useState<(typeof METHODS)[number]>('cash')
  const [guest, setGuest] = useState<{ id: string; name: string } | null>(null)
  const [expiresOn, setExpiresOn] = useState('')
  const [buyerPhone, setBuyerPhone] = useState('')
  const [uses, setUses] = useState('10')
  const [items, setItems] = useState<string[]>([])
  const [paymentId, setPaymentId] = useState(newId)
  const sell = useAction(paymentsApi.sellValue, { refreshes: REFRESH })
  const next = () => {
    setAmount(null)
    setGuest(null)
    setExpiresOn('')
    setBuyerPhone('')
    setItems([])
    setPaymentId(newId())
    sell.reset()
  }
  // Without guest profiles in the plan there is nobody to search, and no credit to put on them.
  const has = useHasFeature()
  const needsGuest = kind === 'store_credit' && !guest
  const passUnfinished = kind === 'pass' && (Number(uses) < 1 || items.length === 0)
  return (
    <>
      <form
        className="grid gap-3 rounded-card border border-line bg-surface p-4"
        onSubmit={(event) => {
          event.preventDefault()
          sell.mutate(
            {
              body: {
                paymentId,
                kind,
                amountFils: amount ?? 0,
                method,
                guestId: guest?.id ?? null,
                expiresOn: expiresOn || null,
                buyerPhone: buyerPhone.trim() || null,
                ...(kind === 'pass' ? { uses: Number(uses), menuItemIds: items } : {}),
              },
            },
            { onError: (e) => toast('error', errorText(e)) },
          )
        }}
      >
        <h2 className="text-lg font-semibold">{t('cards.sell')}</h2>
        <SelectField
          label={t('cards.what')}
          value={kind}
          onChange={(e) => setKind(e.target.value as typeof kind)}
          options={KINDS.filter((k) => k !== 'store_credit' || has('guests')).map((k) => ({
            value: k,
            label: t(`cards.kind.${k}`),
          }))}
        />
        <MoneyField
          label={t(kind === 'pass' ? 'cards.price' : 'drawer.amount')}
          value={amount}
          onChange={setAmount}
        />
        {kind === 'pass' && (
          <>
            <TextField
              label={t('cards.uses')}
              inputMode="numeric"
              dir="ltr"
              value={uses}
              onChange={(e) => setUses(e.target.value.replace(/\D/g, ''))}
            />
            <ItemChoice label={t('cards.items')} value={items} onChange={setItems} />
          </>
        )}
        <SelectField
          label={t('deposit.method')}
          value={method}
          onChange={(e) => setMethod(e.target.value as (typeof METHODS)[number])}
          options={METHODS.map((m) => ({ value: m, label: t(`method.${m}`) }))}
        />
        {!has('guests') ? null : guest ? (
          <p className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{guest.name}</span>
            <Button variant="quiet" onClick={() => setGuest(null)}>
              {t('common:delete')}
            </Button>
          </p>
        ) : (
          <GuestSearch
            label={t(kind === 'store_credit' ? 'cards.guest' : 'cards.guest_optional')}
            onPick={setGuest}
          />
        )}
        <TextField
          label={t('cards.buyer_phone')}
          type="tel"
          dir="ltr"
          value={buyerPhone}
          onChange={(e) => setBuyerPhone(e.target.value)}
        />
        <TextField
          label={t('cards.expires')}
          type="date"
          value={expiresOn}
          onChange={(e) => setExpiresOn(e.target.value)}
        />
        <Button
          type="submit"
          size="lg"
          busy={sell.isPending}
          disabled={!amount || needsGuest || passUnfinished}
        >
          {t('cards.take', { amount: format.money(amount ?? 0) })}
        </Button>
      </form>
      <Dialog
        open={!!sell.data}
        onClose={next}
        title={t('cards.code_title')}
        description={t('cards.code_once')}
        footer={
          <>
            <PrintReceipt paymentId={paymentId} />
            <Button size="lg" onClick={next}>
              {t('cards.code_done')}
            </Button>
          </>
        }
      >
        <Code value={sell.data?.code ?? ''} />
      </Dialog>
    </>
  )
}

function Return({ sale, onClose }: { sale: ValueSale; onClose: () => void }) {
  const t = useT('payments')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('payments')
  const [reason, setReason] = useState('')
  const [refundId] = useState(newId)
  const [terminal, setTerminal] = useState(false)
  const back = useAction(paymentsApi.refundValue, {
    refreshes: REFRESH,
    onDone: onClose,
  })
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('cards.give_back')}
      description={t('cards.give_back_note')}
      footer={
        <Button
          size="lg"
          variant="danger"
          busy={back.isPending}
          disabled={reason.trim().length < 2}
          onClick={() =>
            back.mutate(
              {
                params: { id: sale.paymentId },
                body: { refundId, reason: reason.trim(), cardDone: terminal },
              },
              {
                onError: (error) => {
                  if (error.code === 'give_back_on_terminal') setTerminal(true)
                  toast('error', errorText(error))
                },
              },
            )
          }
        >
          {terminal ? t('refund.terminal_done') : t('refund.give', { amount: format.money(sale.leftFils) })}
        </Button>
      }
    >
      <TextField label={t('refund.reason')} value={reason} onChange={(e) => setReason(e.target.value)} />
    </Dialog>
  )
}
