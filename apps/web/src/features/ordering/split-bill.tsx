import { type Order, orderingApi } from '@mubinflow/contracts'
import { plainDecimal } from '@mubinflow/core'
import { useState } from 'react'
import { useQtyText } from '@/entities/order'
import { useAction } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, MoneyField, TextField, useErrorText, useToast } from '@/shared/ui'
import { Chip, Stepper } from './choice-chip.tsx'

type Mode = 'seat' | 'even' | 'items' | 'amount' | 'percent'
const MODES: Mode[] = ['seat', 'even', 'items', 'amount', 'percent']
const REFRESH = [orderingApi.order, orderingApi.board]

type Body = Parameters<ReturnType<typeof useAction<typeof orderingApi.split>>['mutate']>[0]['body']

/** The ways to divide a bill that nobody has started to pay. */
export function SplitBill({ order }: { order: Order }) {
  const t = useT('ordering')
  const toast = useToast()
  const errorText = useErrorText('ordering')
  const split = useAction(orderingApi.split, { refreshes: REFRESH })
  const [mode, setMode] = useState<Mode | null>(null)
  const [ways, setWays] = useState(order.covers && order.covers > 1 ? order.covers : 2)
  const run = (body: Body) =>
    split.mutate(
      { params: { id: order.id }, body },
      {
        onError: (e) => toast('error', errorText(e)),
        // The answer closes only the way it was sent for: the cashier may be choosing the next one already.
        onSuccess: () => setMode((now) => (now === body?.by ? null : now)),
      },
    )
  return (
    <fieldset className="grid gap-3">
      <legend className="mb-2 font-semibold">{t('split.title')}</legend>
      <div className="flex flex-wrap gap-2">
        {MODES.map((m) => (
          <Chip key={m} on={mode === m} onClick={() => (m === 'seat' ? run({ by: 'seat' }) : setMode(m))}>
            {t(`split.${m}`)}
          </Chip>
        ))}
        {order.checks.length > 1 && (
          <Chip on={false} onClick={() => run({ by: 'none' })}>
            {t('split.none')}
          </Chip>
        )}
      </div>
      {mode === 'even' && (
        <div className="flex flex-wrap items-center gap-3">
          <Stepper
            value={ways}
            onChange={setWays}
            min={2}
            max={50}
            label={t('split.ways')}
            less={t('sheet.less')}
            more={t('sheet.more')}
          />
          <Button size="lg" onClick={() => run({ by: 'even', ways })}>
            {t('split.do')}
          </Button>
        </div>
      )}
      {mode === 'amount' && (
        <ByAmount totalFils={order.totals.totalFils} onSplit={(amounts) => run({ by: 'amount', amounts })} />
      )}
      {mode === 'percent' && <ByPercent onSplit={(percents) => run({ by: 'percent', percents })} />}
      {mode === 'items' && <ByItems order={order} onSplit={(checks) => run({ by: 'items', checks })} />}
    </fieldset>
  )
}

/** One figure for each person but the last, who pays what is left. */
function useShares(whole: number) {
  const [typed, setTyped] = useState<(number | null)[]>([null])
  const rest = whole - typed.reduce<number>((sum, v) => sum + (v ?? 0), 0)
  return {
    typed,
    rest,
    set: (at: number, value: number | null) => setTyped(typed.map((v, i) => (i === at ? value : v))),
    add: () => setTyped([...typed, null]),
    all: typed.every((v) => v !== null && v > 0) && rest > 0 ? [...(typed as number[]), rest] : null,
  }
}

function ByAmount({ totalFils, onSplit }: { totalFils: number; onSplit: (amounts: number[]) => void }) {
  const t = useT('ordering')
  const format = useFormat()
  const shares = useShares(totalFils)
  return (
    <div className="grid justify-items-start gap-3">
      {shares.typed.map((value, i) => (
        <MoneyField
          // biome-ignore lint/suspicious/noArrayIndexKey: people are only added, never taken out or moved
          key={i}
          label={t('split.share_amount', { number: i + 1 })}
          value={value}
          onChange={(next) => shares.set(i, next)}
        />
      ))}
      <p className="font-semibold num" aria-live="polite">
        {t('split.remainder_amount', {
          number: shares.typed.length + 1,
          value: format.money(Math.max(0, shares.rest)),
        })}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button size="lg" variant="secondary" onClick={shares.add}>
          {t('split.add_person')}
        </Button>
        <Button size="lg" disabled={!shares.all} onClick={() => shares.all && onSplit(shares.all)}>
          {t('split.do')}
        </Button>
      </div>
    </div>
  )
}

/** A share as typed, such as "12.5", "12,5" or "١٢٫٥", in hundredths of a percent. Null: not a share. */
function shareOf(typed: string): number | null {
  const plain = plainDecimal(typed.replace('%', ''))
  if (plain === null || !/^\d+(\.\d{1,2})?$/.test(plain)) return null
  const hundredths = Math.round(Number(plain) * 100)
  return hundredths > 0 ? hundredths : null
}

function ByPercent({ onSplit }: { onSplit: (percents: number[]) => void }) {
  const t = useT('ordering')
  // What was typed is kept as it is: a dot that vanishes turns 12.5 into 125.
  const [typed, setTyped] = useState([''])
  const shares = typed.map(shareOf)
  const rest = 10_000 - shares.reduce<number>((sum, v) => sum + (v ?? 0), 0)
  const unread = typed.some((text, i) => text.trim() !== '' && shares[i] === null)
  const why = unread ? 'split.percent_unread' : rest <= 0 ? 'split.percent_over' : null
  const ready = !why && shares.every((v) => v !== null)
  const percent = (hundredths: number) => hundredths / 100
  return (
    <div className="grid justify-items-start gap-3">
      {typed.map((text, i) => (
        <TextField
          // biome-ignore lint/suspicious/noArrayIndexKey: people are only added, never taken out or moved
          key={i}
          label={t('split.share_percent', { number: i + 1 })}
          inputMode="decimal"
          dir="ltr"
          value={text}
          onChange={(e) => setTyped(typed.map((v, at) => (at === i ? e.target.value : v)))}
        />
      ))}
      <p className="font-semibold num" aria-live="polite">
        {t('split.remainder_percent', { number: typed.length + 1, value: percent(Math.max(0, rest)) })}
      </p>
      {why && (
        <p className="text-warn" role="alert">
          {t(why)}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button size="lg" variant="secondary" onClick={() => setTyped([...typed, ''])}>
          {t('split.add_person')}
        </Button>
        <Button
          size="lg"
          disabled={!ready}
          onClick={() => onSplit([...(shares as number[]), rest].map(percent))}
        >
          {t('split.do')}
        </Button>
      </div>
    </div>
  )
}

function ByItems({ order, onSplit }: { order: Order; onSplit: (checks: string[][]) => void }) {
  const t = useT('ordering')
  const localName = useLocalName()
  const qtyText = useQtyText()
  const format = useFormat()
  const [bills, setBills] = useState<string[][]>([[]])
  const lines = order.lines.filter((l) => l.state === 'draft' || l.state === 'sent')
  const toggle = (bill: number, id: string) =>
    setBills(
      bills.map((ids, i) =>
        i !== bill ? ids : ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id],
      ),
    )
  const chosen = bills.filter((ids) => ids.length > 0)
  const labels = lines.map((line) =>
    [
      `${qtyText(line)} ${localName(line)}`,
      line.seat === null ? null : t('seat.number', { seat: line.seat }),
      ...line.options.map(localName),
      line.note,
      format.money(line.amountFils),
    ]
      .filter(Boolean)
      .join(' · '),
  )
  // Two of the same dish at the same price are still two buttons: they are counted.
  const label = (at: number) => {
    const text = labels[at] ?? ''
    if (labels.filter((l) => l === text).length < 2) return text
    return `${text} (${labels.slice(0, at + 1).filter((l) => l === text).length})`
  }
  return (
    <div className="grid gap-3">
      <p className="text-ink-soft">{t('split.items_hint')}</p>
      {bills.map((ids, bill) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: bills are only added, never taken out or moved
        <fieldset key={bill} className="grid gap-2">
          <legend className="font-semibold">{t('split.bill_n', { number: bill + 1 })}</legend>
          <div className="flex flex-wrap gap-2">
            {lines.map((line, at) => (
              <Chip key={line.id} on={ids.includes(line.id)} onClick={() => toggle(bill, line.id)}>
                {label(at)}
              </Chip>
            ))}
          </div>
        </fieldset>
      ))}
      <div className="flex flex-wrap gap-2">
        <Button size="lg" variant="secondary" onClick={() => setBills([...bills, []])}>
          {t('split.add_bill')}
        </Button>
        <Button size="lg" disabled={chosen.length === 0} onClick={() => onSplit(chosen)}>
          {t('split.do')}
        </Button>
      </div>
    </div>
  )
}
