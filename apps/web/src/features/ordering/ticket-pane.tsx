import type { Allergen, Order, OrderLine, SellableItem } from '@mubinflow/contracts'
import { allGroups } from '@mubinflow/core'
import { Minus, Plus, TriangleAlert } from 'lucide-react'
import { useFoodWords, useOptionsText, useQtyText } from '@/entities/order'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { cx } from '@/shared/lib/cx'
import { Badge } from '@/shared/ui'
import { type BasketLine, conflictsOf, estimate } from './basket.ts'

const TONES = { held: 'neutral', new: 'info', preparing: 'warn', ready: 'good', served: 'neutral' } as const

function Details({
  line,
}: {
  line: { seat: number | null; course: number; note: string | null; leaveOut?: string[] }
}) {
  const t = useT('ordering')
  const words = useFoodWords()
  const parts = [
    line.seat ? t('seat.number', { seat: line.seat }) : null,
    line.course ? t(`course.${line.course}`) : null,
    line.leaveOut?.length
      ? t('line.leave_out', { what: line.leaveOut.map(words.tag).join(t('list_comma')) })
      : null,
    line.note,
  ].filter(Boolean)
  return parts.length ? <span className="block text-sm text-ink-soft">{parts.join(' · ')}</span> : null
}

function Allergy({ found }: { found: readonly Allergen[] }) {
  const t = useT('ordering')
  const words = useFoodWords()
  if (found.length === 0) return null
  return (
    <span className="flex items-center gap-1 text-sm font-semibold text-danger">
      <TriangleAlert className="size-4 shrink-0" aria-hidden />
      {t('allergy.has', { allergens: words.allergens(found) })}
    </span>
  )
}

/** The order so far: what was sent, what a guest asks for, and what is about to be sent. */
export function TicketPane({
  order,
  basket,
  items,
  allergies,
  onEdit,
  onStep,
  onLine,
}: {
  order: Order
  basket: readonly BasketLine[]
  items: ReadonlyMap<string, SellableItem>
  allergies: readonly Allergen[]
  onEdit: (line: BasketLine) => void
  onStep: (line: BasketLine, by: 1 | -1) => void
  onLine: (line: OrderLine) => void
}) {
  const t = useT('ordering')
  const localName = useLocalName()
  const format = useFormat()
  const qtyText = useQtyText()
  const optionsText = useOptionsText()
  const lines = order.lines.filter((l) => l.state !== 'removed')
  if (lines.length === 0 && basket.length === 0) {
    return <p className="p-6 text-center text-ink-soft">{t('ticket.empty')}</p>
  }
  return (
    <div className="grid gap-4 p-2">
      {basket.length > 0 && (
        <section aria-labelledby="basket-title">
          <h2 id="basket-title" className="px-1 text-sm font-semibold text-brand-strong">
            {t('ticket.new')}
          </h2>
          <ul className="divide-y divide-line">
            {basket.map((line) => {
              const item = items.get(line.menuItemId)
              const options = line.options.flatMap((c) => {
                const o = allGroups(item?.groups ?? [])
                  .flatMap((g) => g.options)
                  .find((x) => x.id === c.optionId)
                return o && (!o.isDefault || c.onSide) ? [{ ...o, qty: c.qty, onSide: c.onSide }] : []
              })
              const dishes = (line.choices ?? [])
                .map((c) => items.get(c.menuItemId))
                .filter((d) => d !== undefined)
              return (
                <li key={line.key} className="flex items-center gap-1 py-1">
                  <button
                    type="button"
                    className="min-h-14 min-w-0 flex-1 px-1 text-start"
                    onClick={() => onEdit(line)}
                  >
                    <span className="flex justify-between gap-2 font-medium">
                      <span>
                        <span className="num">
                          {qtyText({ qty: line.qty, soldBy: item?.soldBy ?? 'portion' })}
                        </span>{' '}
                        {item ? localName(item) : ''}
                      </span>
                      <span className="num">{format.amount(estimate(line, items))}</span>
                    </span>
                    {options.length > 0 && <span className="block text-sm">{optionsText(options)}</span>}
                    {dishes.length > 0 && (
                      <span className="block text-sm">{dishes.map(localName).join(t('list_comma'))}</span>
                    )}
                    <Details line={line} />
                    <Allergy found={conflictsOf(line, items, allergies)} />
                  </button>
                  {item?.soldBy === 'portion' && (
                    <>
                      <button
                        type="button"
                        aria-label={t('ticket.one_less', { name: localName(item) })}
                        className="grid size-14 shrink-0 place-items-center rounded-control border border-line"
                        onClick={() => onStep(line, -1)}
                      >
                        <Minus className="size-5" aria-hidden />
                      </button>
                      <button
                        type="button"
                        aria-label={t('ticket.one_more', { name: localName(item) })}
                        className="grid size-14 shrink-0 place-items-center rounded-control border border-line"
                        onClick={() => onStep(line, 1)}
                      >
                        <Plus className="size-5" aria-hidden />
                      </button>
                    </>
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      )}
      {lines.length > 0 && (
        <section aria-labelledby="sent-title">
          <h2 id="sent-title" className="px-1 text-sm font-semibold text-ink-soft">
            {t('ticket.on_order')}
          </h2>
          <ul className="divide-y divide-line">
            {lines.map((line) => (
              <li key={line.id}>
                <button
                  type="button"
                  disabled={line.state === 'cancelled' || order.status !== 'open'}
                  className="min-h-14 w-full px-1 py-1 text-start"
                  onClick={() => onLine(line)}
                >
                  <span
                    className={cx(
                      'flex justify-between gap-2',
                      line.state === 'cancelled' && 'line-through text-ink-soft',
                    )}
                  >
                    <span>
                      <span className="num">{qtyText(line)}</span> {localName(line)}
                    </span>
                    <span className="num">{format.amount(line.amountFils)}</span>
                  </span>
                  {line.options.length > 0 && (
                    <span className="block text-sm">{optionsText(line.options)}</span>
                  )}
                  {line.parts.map((p, i) => (
                    // A set can hold the same dish twice.
                    // biome-ignore lint/suspicious/noArrayIndexKey: parts have no id of their own
                    <span key={i} className="block text-sm">
                      {localName(p)}
                      {p.options.length > 0 && `: ${optionsText(p.options)}`}
                    </span>
                  ))}
                  <Details line={line} />
                  <Allergy found={line.allergyConflicts} />
                  <span className="flex flex-wrap gap-1">
                    {line.state === 'draft' && <Badge tone="warn">{t('line.not_sent')}</Badge>}
                    {line.state === 'pending' && <Badge tone="warn">{t('line.pending')}</Badge>}
                    {line.state === 'cancelled' && (
                      <Badge>{t('line.cancelled', { reason: line.cancel?.reason ?? '' })}</Badge>
                    )}
                    {line.kitchen && line.state === 'sent' && (
                      <Badge tone={TONES[line.kitchen]}>{t(`kitchen_state.${line.kitchen}`)}</Badge>
                    )}
                    {line.discountFils > 0 && (
                      <Badge tone="info">
                        {t('line.discount', { amount: format.amount(line.discountFils) })}
                      </Badge>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
