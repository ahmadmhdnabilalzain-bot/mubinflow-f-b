import {
  CASHBACK_REWARD,
  devicesApi,
  fairSplitApi,
  ledgerApi,
  orderingApi,
  type PayView,
  paymentsApi,
  type TakePayment,
  type TillMethod,
  type TillSettings,
} from '@mubinflow/contracts'
import { roundToCoin } from '@mubinflow/core'
import { useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router'
import { useOptionsText, useQtyText } from '@/entities/order'
import { useSession } from '@/entities/session'
import { keepCash, noConnection, useKept } from '@/features/kept/till-outbox.ts'
import { BillCar } from '@/features/nightlife/bill-car.tsx'
import { PendingTerminalTasks } from '@/features/nightlife/terminal-tasks.tsx'
import { TillMinimumPanel } from '@/features/nightlife/till-minimum.tsx'
import { ChargeRows } from '@/features/ordering/charge-rows.tsx'
import { CompanyForm } from '@/features/ordering/company-form.tsx'
import { PayQrDialog } from '@/features/ordering/pay-qr.tsx'
import { AttemptCard } from '@/features/payments/attempt-card.tsx'
import { DepositChoice } from '@/features/payments/deposit-choice.tsx'
import { FairSplitDialog } from '@/features/payments/fair-split-dialog.tsx'
import { ForeignCashDialog } from '@/features/payments/foreign.tsx'
import { HeldDeposit } from '@/features/payments/held-deposit.tsx'
import { DepositSetAside, OwnDeposit } from '@/features/payments/own-deposit.tsx'
import { PayLinkButton } from '@/features/payments/pay-link.tsx'
import { usePaymentNumber } from '@/features/payments/payment-number.ts'
import { usePrintReceipt } from '@/features/payments/printing.ts'
import { ReopenedBalance } from '@/features/payments/reopen.tsx'
import { NextBill, TableBills } from '@/features/payments/table-bills.tsx'
import { TillHeader } from '@/features/payments/till-header.tsx'
import { TipPrompt } from '@/features/payments/tip-prompt.tsx'
import { markHanded, ToHand } from '@/features/payments/to-hand.tsx'
import { PackPayActions, useCashless, useHotelSystemConnected } from '@/features/segments/pay-actions.tsx'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { cx } from '@/shared/lib/cx'
import {
  Button,
  Dialog,
  LinkButton,
  MoneyField,
  QueryView,
  ScreenBody,
  SelectField,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

const REFRESH = [paymentsApi.check, paymentsApi.till, paymentsApi.doubts]
/** Notes a guest is likely to hand over. */
const NOTES = [500, 1_000, 2_000, 5_000, 10_000, 20_000, 50_000, 100_000]

/** The numbers of the money the bill already shows, taken or on its way. */
const shownOn = (view: PayView) => [...view.payments, ...view.pending].map((p) => p.id)

interface Done {
  changeFils: number
  invoiceId: string | null
}

/**
 * What the last payment on this screen came to. It stays with this place in the history, so the change is still
 * there after a look at the receipt, and a bill opened anew does not ask for it to be handed over twice.
 */
function useLastPayment(): [Done | null, (done: Done) => void] {
  const location = useLocation()
  const navigate = useNavigate()
  const done = (location.state as { done?: Done } | null)?.done ?? null
  const setDone = (next: Done) => navigate(location, { replace: true, state: { done: next } })
  return [done, setDone]
}

export default function PayPage() {
  const { id = '' } = useParams()
  const t = useT('payments')
  const view = useApi(paymentsApi.check, { params: { id }, live: ['payments', 'ordering'] })
  const till = useApi(paymentsApi.till, { live: ['payments'] })
  const [done, setDone] = useLastPayment()
  const number = view.data?.orderNumber
  return (
    <div className="flex h-full flex-col">
      <TillHeader title={number ? t('pay.title', { number }) : t('nav.till')} />
      <ScreenBody className="p-3 sm:p-4">
        {view.data && <TableBills orderId={view.data.orderId} checkId={view.data.checkId} />}
        <PendingTerminalTasks />
        {view.data && <BillCar orderId={view.data.orderId} />}
        <QueryView query={view}>
          {(data) =>
            data.status === 'paid' ? (
              <Paid view={data} done={done} />
            ) : data.reopened && data.openFils <= 0 && data.lines.length > 0 ? (
              <ReopenedBalance view={data} />
            ) : data.totalFils === 0 && data.lines.length > 0 ? (
              <>
                <TillMinimumPanel orderId={data.orderId} />
                <NothingToPay view={data} />
              </>
            ) : data.buyerAddressMissing ? (
              <AddressFirst view={data} />
            ) : (
              <>
                <TillMinimumPanel orderId={data.orderId} />
                <PackPayActions checkId={data.checkId} />
                {till.data?.onlineEnabled && !data.practice && data.openFils > data.heldFils && (
                  <div className="mx-auto mb-3 flex max-w-5xl justify-end">
                    <PayLinkButton
                      target={{
                        purpose: 'check',
                        referenceId: data.checkId,
                        amountFils: data.openFils - data.heldFils,
                      }}
                    />
                  </div>
                )}
                <Take
                  key={data.checkId}
                  view={data}
                  coinFils={till.data?.settings.coinFils ?? 25}
                  connected={till.data?.settings.terminal === 'connected'}
                  online={!data.practice && (till.data?.onlineEnabled ?? false)}
                  // Practice money goes into no drawer, whatever its currency.
                  foreign={data.practice ? undefined : till.data?.settings}
                  // Practice money goes into no drawer, so no shift is needed for it.
                  hasShift={data.practice || till.data?.shift !== null}
                  done={done}
                  onDone={setDone}
                />
              </>
            )
          }
        </QueryView>
      </ScreenBody>
    </div>
  )
}

/** A meal given free or paid with a reward: no money, but the bill is still closed and invoiced. */
function NothingToPay({ view }: { view: PayView }) {
  const t = useT('payments')
  const format = useFormat()
  const localName = useLocalName()
  const toast = useToast()
  const errorText = useErrorText('ordering')
  const onError = (e: unknown) => toast('error', errorText(e))
  const close = useAction(orderingApi.closeFree, { refreshes: REFRESH })
  const removeReward = useAction(paymentsApi.removeReward, { refreshes: REFRESH })
  const reward = view.loyalty?.applied
  return (
    <div className="mx-auto grid max-w-md justify-items-stretch gap-3 py-8 text-center">
      <p className="text-3xl font-bold num" data-testid="open">
        {format.money(0)}
      </p>
      <Button
        size="lg"
        busy={close.isPending}
        onClick={() => close.mutate({ params: { id: view.checkId } }, { onError })}
      >
        {t('ordering:bill.close_free')}
      </Button>
      {reward && (
        <Button
          size="lg"
          variant="secondary"
          busy={removeReward.isPending}
          onClick={() => removeReward.mutate({ params: { id: view.checkId } }, { onError })}
        >
          {t('pay.remove_reward', { name: localName(reward) })}
        </Button>
      )}
      <LinkButton to={`/pos/order/${view.orderId}`} size="lg" variant="quiet">
        {t('pay.order')}
      </LinkButton>
    </div>
  )
}

/** Asked before any money is offered: a bill this size could not be invoiced without it. */
function AddressFirst({ view }: { view: PayView }) {
  const t = useT('payments')
  const format = useFormat()
  const connected = useApi(paymentsApi.till).data?.settings.terminal === 'connected'
  return (
    <section aria-label={t('pay.address_title')} className="mx-auto grid max-w-md gap-3">
      <h2 className="text-2xl font-semibold">{t('pay.address_title')}</h2>
      <p className="text-3xl font-bold num">{format.money(view.openFils)}</p>
      <p className="rounded-card bg-warn-soft p-3">{t('pay.address_why')}</p>
      {view.pending.map((attempt) => (
        <AttemptCard key={attempt.id} attempt={attempt} connected={connected} />
      ))}
      <CompanyForm checkId={view.checkId} buyer={view.buyer} addressNeeded />
      <LinkButton to={`/pos/order/${view.orderId}`} size="lg" variant="quiet">
        {t('pay.order')}
      </LinkButton>
    </section>
  )
}

/** The bill is paid: the change in big figures, the receipt, and on to the next guest. */
function Paid({ view, done }: { view: PayView; done: Done | null }) {
  const t = useT('payments')
  const format = useFormat()
  const print = usePrintReceipt()
  const td = useT('devices')
  const choice = useApi(devicesApi.receiptChoices).data?.mine
  const [answered, setAnswered] = useState(false)
  const invoiceId = view.invoiceId
  // The next sale starting says the change was handed over.
  const handedAll = () => view.change && markHanded(view.change.paymentId)
  return (
    <div className="mx-auto grid max-w-md justify-items-center gap-4 py-8 text-center" role="status">
      <h2 className="text-2xl font-semibold">{t('pay.paid')}</h2>
      {view.practice && <p className="font-semibold">{t('pay.practice_done')}</p>}
      <Change view={view} done={done} />
      <DepositLeftOver view={view} />
      <p className="text-ink-soft">
        {format.money(view.totalFils)}
        {view.invoiceNumber ? ` · ${view.invoiceNumber}` : ''}
      </p>
      <div className="grid w-full gap-2">
        <NextBill orderId={view.orderId} checkId={view.checkId} onNext={handedAll} />
        <LinkButton to="/pos/counter" size="lg" focus onClick={handedAll}>
          {t('pay.next')}
        </LinkButton>
        {invoiceId && choice === 'ask' && !answered && (
          <div className="grid gap-2 rounded-card border-2 border-brand bg-surface p-3">
            <p className="text-lg font-semibold">{td('choice.question')}</p>
            <div className="grid grid-cols-2 gap-2">
              <Button
                size="lg"
                onClick={() => {
                  setAnswered(true)
                  print(invoiceId)
                }}
              >
                {td('choice.yes')}
              </Button>
              <Button size="lg" variant="secondary" onClick={() => setAnswered(true)}>
                {td('choice.no')}
              </Button>
            </div>
          </div>
        )}
        {invoiceId && !(choice === 'ask' && !answered) && (
          <Button size="lg" variant="secondary" onClick={() => print(invoiceId)}>
            {t('pay.receipt')}
          </Button>
        )}
        <LinkButton to="/pos/till" size="lg" variant="quiet">
          {t('pay.back')}
        </LinkButton>
      </div>
    </div>
  )
}

/** The bill took less than was held for it: the rest is the guest's, and somebody has to hand it over. */
function DepositLeftOver({ view }: { view: PayView }) {
  const t = useT('payments')
  const format = useFormat()
  const fils = view.deposits.filter((d) => d.matches && d.toReturn).reduce((sum, d) => sum + d.leftFils, 0)
  if (fils <= 0) return null
  return (
    <div className="grid w-full gap-2 rounded-card border-2 border-warn bg-warn-soft p-3" role="alert">
      <p className="text-lg font-semibold">{t('deposit.left_over', { amount: format.money(fils) })}</p>
      <LinkButton to="/pos/deposits" size="lg">
        {t('deposit.give_back')}
      </LinkButton>
    </div>
  )
}

/** The change, from what the server recorded. Practice money is recorded nowhere: the answer is all there is. */
function Change({ view, done }: { view: PayView; done: Done | null }) {
  const t = useT('payments')
  const format = useFormat()
  const fils = view.practice ? (done?.changeFils ?? 0) : (view.change?.fils ?? 0)
  if (fils <= 0) return null
  const id = view.change?.paymentId ?? view.checkId
  return (
    <ToHand key={id} id={id}>
      {t('pay.change')}: <span className="num">{format.money(fils)}</span>
    </ToHand>
  )
}

/** What the money is for, with sizes and other choices, to read back to the guest. */
function Items({ lines }: { lines: PayView['lines'] }) {
  const t = useT('payments')
  const format = useFormat()
  const localName = useLocalName()
  const qtyText = useQtyText()
  const optionsText = useOptionsText()
  return (
    <ul
      aria-label={t('pay.items')}
      className="max-h-64 divide-y divide-line overflow-y-auto rounded-card border border-line bg-surface px-3"
    >
      {lines.map((line) => (
        <li key={line.lineId} className="flex justify-between gap-2 py-2">
          <span className="min-w-0">
            <span className="num">{qtyText(line)}</span> {localName(line)}
            {line.options.length > 0 && (
              <span className="block text-sm text-ink-soft">{optionsText(line.options)}</span>
            )}
          </span>
          <span className="num">{format.amount(line.amountFils)}</span>
        </li>
      ))}
    </ul>
  )
}

type Ask = { method: TillMethod | 'card' } | { method: 'reward' }

function Take({
  view,
  coinFils,
  connected,
  online,
  foreign,
  hasShift,
  done,
  onDone,
}: {
  view: PayView
  coinFils: number
  connected: boolean
  /** The venue's payment company is connected: the guest can scan a code. */
  online: boolean
  /** The till's settings, when it may take other currencies. */
  foreign: TillSettings | undefined
  hasShift: boolean
  done: Done | null
  onDone: (done: Done) => void
}) {
  const t = useT('payments')
  const format = useFormat()
  const localName = useLocalName()
  const toast = useToast()
  const errorText = useErrorText('payments')
  const { can, branch } = useSession()
  const hasRooms = branch.venueTypes.some((v) => v === 'hotel_outlet' || v === 'beach_club')
  const hotelConnected = useHotelSystemConnected()
  const cashless = useCashless()
  const onError = (e: unknown) => toast('error', errorText(e))

  const [ways, setWays] = useState(1)
  const [typed, setTyped] = useState<number | null>(null)
  const [tipFils, setTip] = useState(0)
  const [otherTip, setOtherTip] = useState(false)
  const [tendered, setTendered] = useState<number | null>(null)
  const [ask, setAsk] = useState<Ask | null>(null)
  const [abroad, setAbroad] = useState(false)
  const [scan, setScan] = useState(false)
  const [asking, setAsking] = useState(false)
  const [passOpen, setPassOpen] = useState(false)
  // One number per payment, kept until it is through, so that trying again never takes twice.
  const number = usePaymentNumber(view.checkId, shownOn(view))
  // Whose share of a fair split is being taken: said before the money, so that a lost answer loses nothing.
  const [fair, setFair] = useState(false)
  const [person, setPerson] = useState<{ id: string; dueFils: number } | null>(null)
  const whose = useAction(fairSplitApi.whose)
  const sayWhose = async (paymentId: string) => {
    if (person && person.dueFils === part) {
      await whose.mutateAsync({ params: { id: view.checkId }, body: { personId: person.id, paymentId } })
    }
  }

  const pay = useAction(paymentsApi.pay, { refreshes: REFRESH })
  const free = useAction(orderingApi.closeFree, { refreshes: REFRESH })
  const card = useAction(paymentsApi.startCard, { refreshes: REFRESH })
  const send = useAction(paymentsApi.sendToTerminal, { refreshes: REFRESH })
  const addReward = useAction(paymentsApi.addReward, { refreshes: REFRESH })
  const removeReward = useAction(paymentsApi.removeReward, { refreshes: REFRESH })

  // The order's own deposit is taken off first: what it covers is asked of nobody.
  const dueFils = view.freeFils - view.heldFils
  const share = ways > 1 ? Math.min(dueFils, Math.ceil(view.totalFils / ways)) : dueFils
  const part = Math.min(typed ?? share, dueFils)
  const whole = part === dueFils
  // A part paid in cash is asked for to the coin too; the last part carries the difference.
  const cashPart = whole ? view.cashDueFils : Math.min(roundToCoin(part, coinFils).payable || part, dueFils)
  const cashDue = cashPart + tipFils

  // Awaited rather than handed to mutate as callbacks: the bill can show as paid before the answer is here, and
  // callbacks of a part that has left the screen never run. The change must still be told.
  const take = async (input: Omit<TakePayment, 'paymentId' | 'tipFils'>) => {
    try {
      number.keep()
      await sayWhose(number.id)
      const result = await pay.mutateAsync({
        params: { id: view.checkId },
        body: { ...input, paymentId: number.id, tipFils },
      })
      number.done()
      setPerson(null)
      setTyped(null)
      setTip(0)
      setTendered(null)
      setAsk(null)
      setAbroad(false)
      onDone(result)
    } catch (error) {
      // Cash is in the drawer whether or not the server can hear of it.
      if (noConnection(error) && input.method === 'cash') {
        void keepCash({
          key: number.id,
          checkId: view.checkId,
          orderNumber: view.orderNumber,
          body: { ...input, paymentId: number.id, tipFils },
          changeFils: Math.max(0, (input.tenderedFils ?? 0) - input.amountFils - tipFils),
        })
        number.done()
        setTendered(null)
        setAbroad(false)
        return toast('done', t('ordering:kept.sent_later'))
      }
      onError(error)
    }
  }
  const cash = (received: number) => take({ method: 'cash', amountFils: cashPart, tenderedFils: received })
  const startCard = async () => {
    const paymentId = number.id
    number.keep()
    try {
      await sayWhose(paymentId)
    } catch (error) {
      return onError(error)
    }
    card.mutate(
      { params: { id: view.checkId }, body: { paymentId, amountFils: part, tipFils } },
      {
        onError,
        onSuccess: (result) => {
          if (connected && result.state === 'waiting') send.mutate({ params: { id: paymentId } }, { onError })
          number.done()
          setPerson(null)
          setTyped(null)
          setTip(0)
        },
      },
    )
  }

  const busy = pay.isPending || card.isPending || send.isPending
  // What a guest is likely to hand over: the amount, or the next whole number of each note.
  const quick = [...new Set([cashDue, ...NOTES.map((n) => Math.ceil(cashDue / n) * n)])].slice(0, 5)
  // The booking's or the guest's own: a deposit named at the till for somebody else stays behind its button.
  const own = view.deposits.find((d) => d.own && !d.setAside && d.leftFils > 0)
  const setAside = view.deposits.find((d) => d.setAside && d.leftFils > 0)
  const held = own ?? view.deposits.find((d) => d.matches && !d.own && d.leftFils > 0)
  // Money already in the drawer for this bill and not yet told to the server is not asked for again.
  const cashKept = useKept().waiting.some((e) => e.kind === 'cash' && e.checkId === view.checkId)
  // Given free in full, or by a reward: there is no money to take, only an invoice to issue.
  const nothingToPay = view.totalFils === 0
  const nothingFree = view.freeFils === 0
  const chip = (on: boolean) =>
    cx(
      'min-h-14 min-w-14 rounded-control border px-4 text-lg font-medium',
      on ? 'border-brand bg-brand text-on-brand' : 'border-line bg-surface hover:bg-sunken',
    )
  const heading = 'font-semibold'

  return (
    <div className="mx-auto grid max-w-5xl gap-4 lg:grid-cols-[20rem_1fr]">
      <section aria-label={t('pay.bill')} className="grid content-start gap-3">
        <div className="rounded-card border border-line bg-surface p-4">
          <p className="text-ink-soft">{view.tableNames.join(', ') || t('pay.no_table')}</p>
          <p className="text-3xl font-bold num" data-testid="open">
            {format.money(view.openFils - view.heldFils)}
          </p>
          <p className="text-sm text-ink-soft">
            {t('pay.of_total', { total: format.money(view.totalFils) })}
          </p>
          {view.payments.length > 0 && (
            <ul className="mt-2 grid gap-1 border-t border-line pt-2">
              {view.payments.map((p) => (
                <li key={p.id} className="flex justify-between gap-2">
                  <span>
                    {t(`method.${p.method}`)}
                    {p.detail?.startsWith('unconfirmed:') && (
                      <span className="block text-sm text-warn">{t('pay.unconfirmed')}</span>
                    )}
                  </span>
                  <span className="num">{format.money(p.amountFils)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <Change view={view} done={done} />
        {view.loyalty && (view.loyalty.applied || view.loyalty.rewards.length > 0) && (
          <section aria-label={t('pay.rewards')} className="grid gap-2">
            <h2 className={heading}>
              {view.loyalty.points === null
                ? t('pay.rewards')
                : t('pay.points', { points: view.loyalty.points })}
            </h2>
            <div className="flex flex-wrap gap-2">
              {view.loyalty.applied ? (
                <Button
                  size="lg"
                  variant="secondary"
                  busy={removeReward.isPending}
                  onClick={() => removeReward.mutate({ params: { id: view.checkId } }, { onError })}
                >
                  {t('pay.remove_reward', { name: localName(view.loyalty.applied) })}
                </Button>
              ) : (
                view.loyalty.rewards.map((reward) => (
                  <Button
                    key={reward.rewardId}
                    size="lg"
                    busy={addReward.isPending}
                    onClick={() =>
                      addReward.mutate(
                        { params: { id: view.checkId }, body: { rewardId: reward.rewardId } },
                        { onError },
                      )
                    }
                  >
                    {localName(reward)}
                    {reward.rewardId === CASHBACK_REWARD && ` · ${format.money(reward.amountFils ?? 0)}`}
                  </Button>
                ))
              )}
            </div>
          </section>
        )}
        <Items lines={view.lines} />
        <ChargeRows linesFils={view.lines.reduce((sum, l) => sum + l.amountFils, 0)} totals={view.totals} />
        {view.pending.map((attempt) => (
          <AttemptCard key={attempt.id} attempt={attempt} connected={connected} />
        ))}
        <LinkButton to={`/pos/order/${view.orderId}`} size="lg" variant="secondary">
          {t('pay.order')}
        </LinkButton>
      </section>

      {cashKept ? (
        <p className="rounded-card border-2 border-warn bg-warn-soft p-4 text-lg font-semibold">
          {t('ordering:kept.sent_later')}
        </p>
      ) : nothingToPay ? (
        <div className="grid content-start gap-3">
          <Button
            size="lg"
            busy={free.isPending}
            onClick={() => free.mutate({ params: { id: view.checkId } }, { onError })}
          >
            {t('ordering:bill.close_free')}
          </Button>
        </div>
      ) : nothingFree ? (
        <p className="rounded-card border border-line bg-surface p-4">{t('pay.all_held')}</p>
      ) : (
        <div className="grid content-start gap-4">
          {setAside && <DepositSetAside deposit={setAside} />}
          {own ? (
            <OwnDeposit
              orderId={view.orderId}
              deposit={own}
              openFils={view.freeFils}
              tipFils={tipFils}
              busy={pay.isPending}
              onTake={(amountFils) => take({ method: 'deposit', amountFils, depositId: own.id })}
            />
          ) : (
            held && (
              <HeldDeposit
                deposit={held}
                openFils={view.openFils}
                partFils={part}
                tipFils={tipFils}
                busy={pay.isPending}
                onTake={(amountFils) => take({ method: 'deposit', amountFils, depositId: held.id })}
              />
            )
          )}
          {dueFils > 0 && (
            <>
              <fieldset className="grid gap-2">
                <legend className={cx(heading, 'mb-2')}>{t('pay.how_much')}</legend>
                <div className="flex flex-wrap items-end gap-2">
                  {[1, 2, 3, 4].map((n) => (
                    <button
                      key={n}
                      type="button"
                      aria-pressed={typed === null && ways === n}
                      className={chip(typed === null && ways === n)}
                      onClick={() => {
                        setWays(n)
                        setTyped(null)
                      }}
                    >
                      {n === 1 ? t('pay.all') : t('pay.one_of', { ways: n })}
                    </button>
                  ))}
                  <div className="w-40">
                    <MoneyField label={t('pay.other_amount')} value={typed} onChange={setTyped} />
                  </div>
                  <Button size="lg" variant="secondary" onClick={() => setFair(true)}>
                    {t('fair.open')}
                  </Button>
                </div>
              </fieldset>
              <fieldset className="grid gap-2">
                <legend className={cx(heading, 'mb-2')}>{t('pay.tip')}</legend>
                <div className="flex flex-wrap items-end gap-2">
                  {[0, 500, 1_000, 2_000].map((fils) => (
                    <button
                      key={fils}
                      type="button"
                      aria-pressed={!otherTip && tipFils === fils}
                      className={chip(!otherTip && tipFils === fils)}
                      onClick={() => {
                        setOtherTip(false)
                        setTip(fils)
                      }}
                    >
                      {fils === 0 ? t('pay.no_tip') : format.amount(fils)}
                    </button>
                  ))}
                  <Button size="lg" variant="quiet" disabled={part <= 0} onClick={() => setAsking(true)}>
                    {t('tip_prompt.ask')}
                  </Button>
                  <div className="w-40">
                    <MoneyField
                      label={t('pay.other_tip')}
                      value={otherTip ? tipFils : null}
                      onChange={(value) => {
                        setOtherTip(true)
                        setTip(value ?? 0)
                      }}
                    />
                  </div>
                </div>
              </fieldset>

              {cashless ? (
                <p className="text-lg font-semibold">{t('pay.no_cash')}</p>
              ) : (
                <section
                  aria-labelledby="cash"
                  className="grid gap-2 rounded-card border border-line bg-surface p-3"
                >
                  <h2 id="cash" className="flex justify-between text-xl font-semibold">
                    <span>{t('method.cash')}</span>
                    <span className="num">{format.money(cashDue)}</span>
                  </h2>
                  {hasShift ? (
                    <>
                      <div className="flex flex-wrap gap-2">
                        {quick.map((received) => (
                          <Button
                            key={received}
                            // Enter takes the exact amount: a sale by keyboard ends without the mouse.
                            autoFocus={!held && received === cashDue}
                            size="lg"
                            variant={received === cashDue ? 'primary' : 'secondary'}
                            disabled={busy || part <= 0}
                            onClick={() => cash(received)}
                          >
                            {received === cashDue ? t('pay.exact') : format.amount(received)}
                          </Button>
                        ))}
                      </div>
                      <div className="flex flex-wrap items-end gap-2">
                        <div className="w-40">
                          <MoneyField label={t('pay.received')} value={tendered} onChange={setTendered} />
                        </div>
                        <Button
                          size="lg"
                          variant="secondary"
                          disabled={busy || tendered === null || tendered < cashDue}
                          onClick={() => tendered !== null && cash(tendered)}
                        >
                          {t('pay.take_cash')}
                        </Button>
                        {foreign && foreign.currencies.length > 0 && (
                          <Button
                            size="lg"
                            variant="secondary"
                            disabled={busy || part <= 0}
                            onClick={() => setAbroad(true)}
                          >
                            {t('foreign.title')}
                          </Button>
                        )}
                      </div>
                    </>
                  ) : (
                    <div className="flex flex-wrap items-center gap-3">
                      <p>{t('pay.cash_needs_shift')}</p>
                      <LinkButton to={`/pos/shift?back=/pos/pay/${view.checkId}`} size="lg">
                        {t('till.open_shift')}
                      </LinkButton>
                    </div>
                  )}
                </section>
              )}

              <div className="flex flex-wrap gap-2">
                <Button size="lg" disabled={busy || part <= 0} onClick={startCard}>
                  {t('method.card')} · <span className="num">{format.money(part + tipFils)}</span>
                </Button>
                {online && (
                  <Button size="lg" variant="secondary" onClick={() => setScan(true)}>
                    {t('ordering:qr.show')}
                  </Button>
                )}
                <Button size="lg" variant="secondary" onClick={() => setAsk({ method: 'gift_card' })}>
                  {t('method.gift_card')}
                </Button>
                <Button size="lg" variant="secondary" onClick={() => setPassOpen(true)}>
                  {t('method.pass')}
                </Button>
                {view.credit.length > 0 && (
                  <Button size="lg" variant="secondary" onClick={() => setAsk({ method: 'store_credit' })}>
                    {t('method.store_credit')}
                  </Button>
                )}
                {view.deposits.length > 0 && (
                  <Button size="lg" variant="secondary" onClick={() => setAsk({ method: 'deposit' })}>
                    {t('method.deposit')}
                  </Button>
                )}
                {(['room_charge', 'house_account', 'staff_meal', 'owner', 'bank_transfer'] as const)
                  // A room to charge is only where there are rooms; with the hotel's system the till has its own way.
                  .filter((method) => method !== 'room_charge' || (hasRooms && !hotelConnected))
                  .map((method) => (
                    <Button key={method} size="lg" variant="secondary" onClick={() => setAsk({ method })}>
                      {t(`method.${method}`)}
                    </Button>
                  ))}
              </div>

              {!can('payments.on_account') && (
                <p className="text-sm text-ink-soft">{t('pay.account_needs_manager')}</p>
              )}
            </>
          )}
        </div>
      )}

      {abroad && foreign && (
        <ForeignCashDialog
          settings={foreign}
          dueFils={cashPart}
          tipFils={tipFils}
          busy={pay.isPending}
          onClose={() => setAbroad(false)}
          onTake={(amountFils, notes) => take({ method: 'cash', amountFils, foreign: notes })}
        />
      )}

      {asking && (
        <TipPrompt
          billFils={part}
          onChoose={(tip) => {
            setOtherTip(tip > 0)
            setTip(tip)
          }}
          onClose={() => setAsking(false)}
        />
      )}
      {fair && (
        <FairSplitDialog
          checkId={view.checkId}
          onClose={() => setFair(false)}
          onTake={(id, dueFils) => {
            setPerson({ id, dueFils })
            setTyped(dueFils)
            setFair(false)
          }}
        />
      )}
      {scan && <PayQrDialog checkId={view.checkId} onClose={() => setScan(false)} />}
      {passOpen && <UsePassDialog view={view} onClose={() => setPassOpen(false)} />}
      {ask && ask.method !== 'reward' && (
        <OtherMethod
          method={ask.method}
          view={view}
          part={part}
          tipFils={tipFils}
          busy={pay.isPending}
          onClose={() => setAsk(null)}
          onTake={take}
        />
      )}
    </div>
  )
}

/** A pass the guest holds, or the code of one: what it covers comes off the bill. */
function UsePassDialog({ view, onClose }: { view: PayView; onClose: () => void }) {
  const t = useT('payments')
  const errorText = useErrorText('payments')
  const toast = useToast()
  const [code, setCode] = useState('')
  const number = usePaymentNumber(`pass.${view.checkId}`, shownOn(view))
  const use = useAction(paymentsApi.usePass, { refreshes: REFRESH })
  const take = (by: { code: string } | { accountId: string }) => {
    number.keep()
    use.mutate(
      { params: { id: view.checkId }, body: { paymentId: number.id, ...by } },
      {
        onSuccess: (result) => {
          number.done()
          toast('done', t('pay.pass_used', { count: result.uses }))
          onClose()
        },
        onError: (error) => toast('error', errorText(error)),
      },
    )
  }
  return (
    <Dialog open onClose={onClose} title={t('method.pass')}>
      <div className="grid gap-3">
        {view.passes.map((pass) => (
          <Button
            key={pass.accountId}
            size="lg"
            busy={use.isPending}
            onClick={() => take({ accountId: pass.accountId })}
          >
            {t('pay.use_pass', { name: pass.label ?? t('method.pass'), count: pass.usesLeft })}
          </Button>
        ))}
        <TextField
          label={t('pay.pass_code')}
          value={code}
          dir="ltr"
          autoFocus
          autoComplete="off"
          onChange={(e) => setCode(e.target.value)}
        />
        <Button
          size="lg"
          variant="secondary"
          busy={use.isPending}
          disabled={code.trim().length < 4}
          onClick={() => take({ code })}
        >
          {t('pay.use_code')}
        </Button>
      </div>
    </Dialog>
  )
}

/** Gift card, store credit, deposit, or money somebody else will pay: one question, then the button. */
function OtherMethod({
  method,
  view,
  part,
  tipFils,
  busy,
  onClose,
  onTake,
}: {
  method: TillMethod | 'card'
  view: PayView
  part: number
  tipFils: number
  busy: boolean
  onClose: () => void
  onTake: (input: Omit<TakePayment, 'paymentId' | 'tipFils'>) => void
}) {
  const t = useT('payments')
  const format = useFormat()
  const errorText = useErrorText('payments')
  const toast = useToast()
  const { can } = useSession()
  const [text, setText] = useState('')
  /** Who of a company is signing, by account. */
  const [signer, setSigner] = useState<Record<string, string>>({})
  const check = useAction(paymentsApi.giftCard)
  const localName = useLocalName()
  const accounts = useApi(ledgerApi.houseAccountChoices, {
    enabled: method === 'house_account',
    live: ['ledger'],
  })
  const choose = method === 'house_account' && (accounts.data?.length ?? 0) > 0
  if (method === 'card') return null

  const button = (amountFils: number, extra: Partial<TakePayment> = {}, label?: string, off = false) => (
    <Button
      size="lg"
      busy={busy}
      disabled={off || amountFils <= 0}
      onClick={() => onTake({ method, amountFils, ...extra })}
    >
      {label ?? t('pay.take', { amount: format.money(amountFils + tipFils) })}
    </Button>
  )

  return (
    <Dialog open onClose={onClose} title={t(`method.${method}`)}>
      <div className="grid gap-3">
        {(method === 'gift_card' || method === 'store_credit') && view.offlineCardFils !== null && (
          <p role="status" className="rounded-control bg-warn-soft p-3 text-warn">
            {t('pay.line_down', { amount: format.money(view.offlineCardFils) })}
          </p>
        )}
        {method === 'gift_card' && (
          <>
            <TextField
              label={t('pay.code')}
              value={text}
              dir="ltr"
              autoFocus
              autoComplete="off"
              onChange={(e) => {
                setText(e.target.value)
                check.reset()
              }}
            />
            {check.data ? (
              <>
                <p role="status">{t('pay.on_card', { amount: format.money(check.data.balanceFils) })}</p>
                {button(Math.min(part, Math.max(0, check.data.balanceFils - tipFils)), { code: text })}
              </>
            ) : (
              <Button
                size="lg"
                busy={check.isPending}
                disabled={text.trim().length < 4}
                onClick={() =>
                  check.mutate({ body: { code: text } }, { onError: (e) => toast('error', errorText(e)) })
                }
              >
                {t('pay.check_card')}
              </Button>
            )}
          </>
        )}
        {method === 'store_credit' &&
          view.credit.map((account) => (
            <div key={account.accountId} className="grid gap-1">
              <p>{t('pay.on_card', { amount: format.money(account.balanceFils) })}</p>
              {button(Math.min(part, Math.max(0, account.balanceFils - tipFils)), {
                accountId: account.accountId,
              })}
            </div>
          ))}
        {method === 'deposit' && (
          <>
            {tipFils > 0 && <p role="alert">{t('errors.no_tip_from_deposit')}</p>}
            <DepositChoice
              deposits={view.deposits}
              render={(deposit) =>
                button(Math.min(part, deposit.leftFils), { depositId: deposit.id }, undefined, tipFils > 0)
              }
            />
          </>
        )}
        {method === 'house_account' && !choose && !accounts.isLoading && (
          <div className="grid gap-2">
            <p>{t('pay.no_accounts')}</p>
            {can('ledger.receivables') && (
              <LinkButton to="/money/customer-accounts" size="lg">
                {t('pay.add_account')}
              </LinkButton>
            )}
          </div>
        )}
        {choose &&
          accounts.data?.map((account) => {
            const over = account.availableFils !== null && account.availableFils < part + tipFils
            return (
              <div key={account.id} className="grid gap-1">
                <p className="text-sm text-ink-soft">
                  {account.blocked
                    ? t('pay.account_blocked')
                    : account.availableFils === null
                      ? t('pay.account_no_limit')
                      : t('pay.account_can_take', { amount: format.money(account.availableFils) })}
                </p>
                {account.named && (
                  <SelectField
                    label={t('pay.who_signs', { name: localName(account) })}
                    placeholder={t('pay.choose_signer')}
                    value={signer[account.id] ?? ''}
                    onChange={(e) => setSigner({ ...signer, [account.id]: e.target.value })}
                    options={account.people.map((p) => ({
                      value: p.id,
                      label:
                        p.leftFils === null
                          ? p.name
                          : t('pay.signer_left', { name: p.name, amount: format.money(p.leftFils) }),
                    }))}
                  />
                )}
                {button(
                  part,
                  {
                    accountId: account.id,
                    detail: account.name,
                    ...(account.named ? { personId: signer[account.id] } : {}),
                  },
                  t('pay.on_account_of', {
                    name: localName(account),
                    amount: format.money(part + tipFils),
                  }),
                  account.blocked || over || (account.named && !signer[account.id]),
                )}
              </div>
            )
          })}
        {(method === 'room_charge' ||
          method === 'staff_meal' ||
          method === 'owner' ||
          method === 'bank_transfer') && (
          <>
            <TextField
              label={t(`pay.detail.${method}`)}
              value={text}
              autoFocus
              onChange={(e) => setText(e.target.value)}
            />
            {button(part, { detail: text.trim() }, undefined, text.trim() === '')}
          </>
        )}
      </div>
    </Dialog>
  )
}
