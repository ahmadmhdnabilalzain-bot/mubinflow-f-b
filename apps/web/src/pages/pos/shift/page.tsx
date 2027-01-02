import { type Currency, paymentsApi, type ShiftSummary, type Till } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { useSession } from '@/entities/session'
import { OpenTabs, useOpenTabs } from '@/features/nightlife/open-tabs.tsx'
import { UnpaidCovers } from '@/features/nightlife/unpaid-covers.tsx'
import { CardTips } from '@/features/payments/card-tips.tsx'
import { DecimalField } from '@/features/payments/foreign.tsx'
import { freeDrawer } from '@/features/payments/free-drawer.ts'
import { PrintReportButton } from '@/features/payments/print-report-button.tsx'
import { ReportView } from '@/features/payments/report-view.tsx'
import { TillHeader } from '@/features/payments/till-header.tsx'
import { UnpaidBills, useUnpaidBills } from '@/features/payments/unpaid-bills.tsx'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { useArmed } from '@/shared/lib/use-armed.ts'
import {
  Button,
  CheckboxField,
  Dialog,
  MoneyField,
  QueryView,
  ScreenBody,
  SelectField,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

const REFRESH = [paymentsApi.till]
/** UAE notes and coins, in fils. */
const DENOMINATIONS = [100_000, 50_000, 20_000, 10_000, 5_000, 2_000, 1_000, 500, 100, 50, 25]
const DRAWER_KEY = 'mf.drawer'

export default function ShiftPage() {
  const t = useT('payments')
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const till = useApi(paymentsApi.till, { live: ['payments'] })
  const [closed, setClosed] = useState<ShiftSummary | null>(null)
  return (
    <div className="flex h-full flex-col">
      <TillHeader title={t('shift.title')} />
      <ScreenBody className="p-3 sm:p-4">
        <div className="mx-auto grid max-w-2xl gap-4">
          {closed && <Closed shift={closed} />}
          <CardTips />
          <UnpaidCovers />
          <QueryView query={till}>
            {(data) =>
              data.shift ? (
                <Open shift={data.shift} onClosed={setClosed} />
              ) : (
                <Start
                  till={data}
                  // It appears where "Close shift" was just pressed.
                  justClosed={closed !== null}
                  onStarted={() => {
                    setClosed(null)
                    // Somebody who came to take cash for a bill goes back to it.
                    const back = params.get('back')
                    if (back?.startsWith('/pos/pay/')) navigate(back, { replace: true })
                  }}
                />
              )
            }
          </QueryView>
        </div>
      </ScreenBody>
    </div>
  )
}

function Closed({ shift }: { shift: ShiftSummary }) {
  const t = useT('payments')
  const { can } = useSession()
  const format = useFormat()
  const difference = (shift.countedCashFils ?? 0) - (shift.expectedCashFils ?? 0)
  return (
    <div className="rounded-card border border-line bg-brand-soft p-4" role="status">
      <h2 className="font-semibold">{t('shift.closed', { number: shift.number })}</h2>
      <p>
        {t('shift.counted_was', { counted: format.money(shift.countedCashFils ?? 0) })}{' '}
        {difference === 0
          ? t('shift.no_difference')
          : difference > 0
            ? t('shift.over', { amount: format.money(difference) })
            : t('shift.short', { amount: format.money(-difference) })}
      </p>
      {can('payments.view') && <PrintReportButton of={{ shiftId: shift.id }} />}
    </div>
  )
}

function Start({ till, justClosed, onStarted }: { till: Till; justClosed: boolean; onStarted: () => void }) {
  const armed = useArmed(justClosed)
  const t = useT('payments')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('payments')
  const [drawer, setDrawer] = useState(() =>
    freeDrawer(till.drawers, localStorage.getItem(DRAWER_KEY), t('shift.first_drawer')),
  )
  const known = till.drawers.find((d) => d.drawer === drawer.trim())
  const [typed, setTyped] = useState<number | null>(null)
  const float = typed ?? known?.leftFils ?? 0
  const open = useAction(paymentsApi.openShift, { refreshes: REFRESH, onDone: onStarted })
  return (
    <form
      className="grid gap-4 rounded-card border border-line bg-surface p-4"
      onSubmit={(event) => {
        event.preventDefault()
        localStorage.setItem(DRAWER_KEY, drawer.trim())
        open.mutate(
          { body: { drawer: drawer.trim(), floatFils: float } },
          { onError: (e) => toast('error', errorText(e)) },
        )
      }}
    >
      <h2 className="text-xl font-semibold">{t('till.open_shift')}</h2>
      {till.drawers.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {till.drawers.map((d) => (
            <Button
              key={d.drawer}
              size="lg"
              variant={d.drawer === drawer ? 'primary' : 'secondary'}
              disabled={d.openBy !== null}
              onClick={() => {
                setDrawer(d.drawer)
                setTyped(null)
              }}
            >
              {d.drawer}
              {d.openBy ? ` · ${d.openBy}` : ''}
            </Button>
          ))}
        </div>
      )}
      <TextField label={t('shift.drawer')} value={drawer} onChange={(e) => setDrawer(e.target.value)} />
      <MoneyField label={t('shift.float')} value={float} onChange={setTyped} />
      {known && (
        <p className="text-sm text-ink-soft">{t('shift.left', { amount: format.money(known.leftFils) })}</p>
      )}
      <Button type="submit" size="lg" busy={open.isPending} disabled={!armed || !drawer.trim()}>
        {t('till.open_shift')}
      </Button>
    </form>
  )
}

type Kind = 'no_sale' | 'pay_in' | 'pay_out' | 'safe_drop' | 'bank_deposit'

function Open({ shift, onClosed }: { shift: ShiftSummary; onClosed: (shift: ShiftSummary) => void }) {
  const t = useT('payments')
  const format = useFormat()
  const { can } = useSession()
  const [moving, setMoving] = useState<Kind | null>(null)
  const [counting, setCounting] = useState(false)
  const [reading, setReading] = useState(false)
  return (
    <>
      <div className="rounded-card border border-line bg-surface p-4">
        <h2 className="text-xl font-semibold">
          {t('shift.number', { number: shift.number })} · {shift.drawer}
        </h2>
        <p className="text-ink-soft">
          {shift.userName} · {format.dateTime(shift.openedAt)} ·{' '}
          {t('shift.started_with', { amount: format.money(shift.openingFloatFils) })}
        </p>
      </div>
      <section aria-label={t('shift.drawer')} className="flex flex-wrap gap-2">
        {(['no_sale', 'pay_in', 'pay_out', 'safe_drop', 'bank_deposit'] as const).map((kind) => (
          <Button key={kind} size="lg" variant="secondary" onClick={() => setMoving(kind)}>
            {t(`drawer.${kind}`)}
          </Button>
        ))}
        {can('payments.view') && (
          <Button size="lg" variant="secondary" aria-expanded={reading} onClick={() => setReading(!reading)}>
            {t('shift.x_report')}
          </Button>
        )}
      </section>
      {reading && <XReport id={shift.id} />}
      {counting ? (
        <Count shift={shift} onClosed={onClosed} />
      ) : (
        <Button size="lg" onClick={() => setCounting(true)}>
          {t('shift.close')}
        </Button>
      )}
      {moving && <Move kind={moving} onClose={() => setMoving(null)} />}
    </>
  )
}

function XReport({ id }: { id: string }) {
  const report = useApi(paymentsApi.shiftReport, { params: { id }, live: ['payments'] })
  return (
    <div className="rounded-card border border-line bg-surface p-4">
      <QueryView query={report}>{(data) => <ReportView report={data} />}</QueryView>
      <PrintReportButton of={{ shiftId: id }} />
    </div>
  )
}

function Move({ kind, onClose }: { kind: Kind; onClose: () => void }) {
  const t = useT('payments')
  const toast = useToast()
  const errorText = useErrorText('payments')
  const [amount, setAmount] = useState<number | null>(null)
  const [reason, setReason] = useState('')
  // One key for one movement: tapped again after a lost answer, it is not put in the drawer twice. Another amount or
  // reason is another movement.
  const [requestKey, setRequestKey] = useState(newId)
  const move = useAction(paymentsApi.drawer, {
    refreshes: REFRESH,
    onDone: () => {
      toast('done', t('drawer.done'))
      onClose()
    },
  })
  const ready = reason.trim().length >= 2 && (kind === 'no_sale' || (amount ?? 0) > 0)
  return (
    <Dialog
      open
      onClose={onClose}
      title={t(`drawer.${kind}`)}
      footer={
        <Button
          size="lg"
          busy={move.isPending}
          disabled={!ready}
          onClick={() =>
            move.mutate(
              { body: { kind, amountFils: amount ?? 0, reason: reason.trim() }, requestKey },
              { onError: (e) => toast('error', errorText(e)) },
            )
          }
        >
          {t(`drawer.${kind}`)}
        </Button>
      }
    >
      <div className="grid gap-3">
        {kind !== 'no_sale' && (
          <MoneyField
            label={t('drawer.amount')}
            value={amount}
            onChange={(value) => {
              setAmount(value)
              setRequestKey(newId())
            }}
            autoFocus
          />
        )}
        <TextField
          label={t('drawer.reason')}
          value={reason}
          onChange={(e) => {
            setReason(e.target.value)
            setRequestKey(newId())
          }}
        />
      </div>
    </Dialog>
  )
}

/** The blind count: note by note, and only then what it should have been. */
function Count({ shift, onClosed }: { shift: ShiftSummary; onClosed: (shift: ShiftSummary) => void }) {
  const t = useT('payments')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('payments')
  const onError = (e: unknown) => toast('error', errorText(e))
  const unpaid = useUnpaidBills()
  const [unpaidSeen, setUnpaidSeen] = useState(false)
  const till = useApi(paymentsApi.till)
  const [abroad, setAbroad] = useState<Partial<Record<Currency, number>>>({})
  // Every currency the till takes, and any this shift holds from before the owner changed that.
  const currencies = [
    ...new Set([
      ...(till.data?.settings.currencies.map((c) => c.code) ?? []),
      ...(till.data?.foreignHeld ?? []),
    ]),
  ]
  const [counts, setCounts] = useState<Record<number, string>>({})
  const [other, setOther] = useState<number | null>(null)
  const [toSafe, setToSafe] = useState<number | null>(null)
  const [reason, setReason] = useState('')
  const [next, setNext] = useState('')
  const openTabs = useOpenTabs()
  const [tabsSeen, setTabsSeen] = useState(false)
  // Tabs of tonight only have to be seen; carried over ones have been dealt with already.
  const askAboutTabs = openTabs.some((x) => !x.lastNight && !x.keptReason)
  const count = useAction(paymentsApi.countShift)
  const close = useAction(paymentsApi.closeShift, { refreshes: REFRESH, onDone: onClosed })

  const notes = [
    ...DENOMINATIONS.map((fils) => ({ fils, count: Number(counts[fils] ?? 0) })),
    { fils: 1, count: other ?? 0 },
  ]
  const total = notes.reduce((sum, n) => sum + n.fils * n.count, 0)
  const result = count.data

  if (!result) {
    return (
      <form
        className="grid gap-3 rounded-card border border-line bg-surface p-4"
        onSubmit={(event) => {
          event.preventDefault()
          count.mutate(
            {
              params: { id: shift.id },
              body: {
                notes,
                foreign: currencies.map((currency) => ({ currency, minor: abroad[currency] ?? 0 })),
              },
            },
            { onError },
          )
        }}
      >
        <OpenTabs tabs={openTabs} />
        <h3 className="text-lg font-semibold">{t('shift.count_title')}</h3>
        <p className="text-ink-soft">{t('shift.count_hint')}</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {DENOMINATIONS.map((fils) => (
            <label key={fils} className="flex items-center gap-2">
              <span className="w-16 font-medium num">{format.amount(fils)}</span>
              <input
                inputMode="numeric"
                dir="ltr"
                aria-label={t('shift.how_many', { value: format.amount(fils) })}
                value={counts[fils] ?? ''}
                onChange={(e) =>
                  setCounts({ ...counts, [fils]: e.target.value.replace(/\D/g, '').slice(0, 4) })
                }
                className="min-h-14 w-full min-w-0 rounded-control border border-line bg-surface px-3 text-lg"
              />
            </label>
          ))}
        </div>
        <MoneyField label={t('shift.other_coins')} value={other} onChange={setOther} />
        {currencies.map((currency) => (
          <DecimalField
            key={currency}
            label={t('shift.foreign', { currency: t(`currency.${currency}`) })}
            places={2}
            value={abroad[currency] ?? null}
            onChange={(minor) => setAbroad((all) => ({ ...all, [currency]: minor ?? 0 }))}
          />
        ))}
        <p className="flex justify-between text-xl font-semibold">
          <span>{t('report.counted')}</span>
          <span className="num">{format.money(total)}</span>
        </p>
        <Button type="submit" size="lg" busy={count.isPending}>
          {t('shift.count_done')}
        </Button>
      </form>
    )
  }

  const difference = result.differenceFils
  return (
    <form
      className="grid gap-3 rounded-card border border-line bg-surface p-4"
      onSubmit={(event) => {
        event.preventDefault()
        close.mutate(
          {
            params: { id: shift.id },
            body: {
              toSafeFils: toSafe ?? 0,
              reason: reason.trim() || null,
              handOverTo: next || null,
              openTabsSeen: tabsSeen,
            },
          },
          { onError },
        )
      }}
    >
      <UnpaidBills bills={unpaid} />
      {unpaid.length > 0 && (
        <CheckboxField label={t('shift.unpaid_seen')} checked={unpaidSeen} onChange={setUnpaidSeen} />
      )}
      <OpenTabs tabs={openTabs} />
      {askAboutTabs && (
        <CheckboxField label={t('nightlife:left_open.yes')} checked={tabsSeen} onChange={setTabsSeen} />
      )}
      <h3 className="text-lg font-semibold">
        {t('shift.counted_was', { counted: format.money(result.countedFils) })}
      </h3>
      <p
        className={difference < 0 ? 'text-xl font-semibold text-danger' : 'text-xl font-semibold'}
        role="status"
      >
        {difference === 0
          ? t('shift.no_difference')
          : difference > 0
            ? t('shift.over', { amount: format.money(difference) })
            : t('shift.short', { amount: format.money(-difference) })}
      </p>
      {difference !== 0 && (
        <TextField
          label={t('shift.why')}
          value={reason}
          required={result.needsReason}
          onChange={(e) => setReason(e.target.value)}
        />
      )}
      <MoneyField label={t('shift.to_safe')} value={toSafe} onChange={setToSafe} />
      <p className="text-sm text-ink-soft">
        {t('shift.stays', { amount: format.money(Math.max(0, result.countedFils - (toSafe ?? 0))) })}
      </p>
      <SelectField
        label={t('shift.hand_over')}
        value={next}
        onChange={(e) => setNext(e.target.value)}
        placeholder={t('shift.nobody')}
        options={result.mayTakeOver.map((p) => ({ value: p.id, label: p.name }))}
      />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="lg" busy={close.isPending} disabled={unpaid.length > 0 && !unpaidSeen}>
          {t('shift.close')}
        </Button>
        <Button size="lg" variant="quiet" onClick={() => count.reset()}>
          {t('shift.count_again')}
        </Button>
      </div>
    </form>
  )
}
