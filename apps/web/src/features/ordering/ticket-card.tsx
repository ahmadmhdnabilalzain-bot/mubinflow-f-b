import type { Ticket } from '@mubinflow/contracts'
import { mentionsAllergy } from '@mubinflow/core'
import { BookOpen, Check, Repeat, TriangleAlert, Zap } from 'lucide-react'
import {
  minutesSince,
  useDueText,
  useFoodWords,
  useOptionsText,
  useOtherOptionsText,
  useQtyText,
} from '@/entities/order'
import { useLocalName, useOtherName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { cx } from '@/shared/lib/cx'

/** One ticket on the kitchen screen, readable at arm's length. The whole bottom button moves it on. */
export function TicketCard({
  ticket,
  now,
  keyNumber,
  showStation,
  onBump,
  onLine,
  onRecipe,
}: {
  ticket: Ticket
  now: number
  keyNumber: number | null
  showStation: boolean
  onBump: () => void
  onLine: (lineId: string, ready: boolean) => void
  /** Given when the branch shows recipe cards. */
  onRecipe?: ((lineId: string) => void) | undefined
}) {
  const t = useT('ordering')
  const localName = useLocalName()
  const words = useFoodWords()
  const dueText = useDueText()
  const format = useFormat()
  const qtyText = useQtyText()
  const optionsText = useOptionsText()
  const otherName = useOtherName()
  const otherOptions = useOtherOptionsText()
  const late = Boolean(ticket.dueBy && ticket.state !== 'held' && Date.parse(ticket.dueBy) < now)
  const where = ticket.tableNames.length
    ? ticket.tableNames.join(' + ')
    : (ticket.customerName ?? t(`channel.${ticket.channel}`))
  const allergic = ticket.allergies.length > 0 || ticket.lines.some((l) => l.allergyConflicts.length > 0)
  // Until somebody says they saw the allergy, that is the only thing the ticket can do.
  const unseen = ticket.unseenAllergies.length > 0 && ticket.state !== 'held'
  const action = unseen
    ? ticket.state === 'new'
      ? t('kds.seen_allergy')
      : t('kds.saw_allergy')
    : ticket.state === 'new'
      ? allergic
        ? t('kds.seen_allergy')
        : t('kds.start')
      : ticket.state === 'preparing'
        ? t('kds.ready')
        : null
  return (
    <article
      aria-label={`#${ticket.orderNumber} ${where}`}
      className={cx(
        'flex flex-col overflow-hidden rounded-card border-2 bg-surface',
        late ? 'border-danger' : ticket.state === 'preparing' ? 'border-warn' : 'border-line',
        ticket.state === 'held' && 'opacity-60',
      )}
    >
      <header className="flex items-start gap-2 bg-sunken px-3 py-2">
        {keyNumber !== null && (
          <kbd className="rounded-control border border-line px-2 text-lg font-semibold num">{keyNumber}</kbd>
        )}
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-2xl font-semibold">{where}</h2>
          {ticket.brand && (
            <p className="truncate font-semibold">
              <bdi>{ticket.brand}</bdi>
            </p>
          )}
          <p className="text-sm text-ink-soft">
            #{ticket.orderNumber}
            {ticket.course > 0 && ` · ${t(`course.${ticket.course}`)}`}
            {showStation &&
              ticket.stationName &&
              ` · ${localName({ name: ticket.stationName, nameAr: ticket.stationNameAr })}`}
            {ticket.waiterName && ` · ${ticket.waiterName}`}
          </p>
          {ticket.handover && (
            <p className="font-semibold">
              {t(`handover.${ticket.handover}`)}
              {ticket.car && ` · ${ticket.car}`}
            </p>
          )}
          {ticket.dueAt && (
            <p className="font-semibold">
              {ticket.atMaghrib
                ? t('iftar.ticket', { time: format.time(ticket.dueAt) })
                : dueText(ticket.dueAt)}
            </p>
          )}
        </div>
        <div className="text-end">
          {ticket.firedAt ? (
            <p className={cx('text-2xl font-semibold num', late && 'text-danger')}>
              {t('minutes', { count: minutesSince(ticket.firedAt, now) })}
            </p>
          ) : (
            <p className="font-semibold">{t('kds.held')}</p>
          )}
          {late && <p className="text-sm font-semibold text-danger">{t('kds.late')}</p>}
          {ticket.recalled && <p className="text-sm font-semibold">{t('kds.recalled')}</p>}
        </div>
      </header>
      {ticket.practice && (
        <p className="bg-warn px-3 py-2 text-xl font-bold text-white dark:text-black">
          {t('practice.ticket')}
        </p>
      )}
      {ticket.again && (
        <p className="flex items-center gap-2 border-s-8 border-warn bg-warn-soft px-3 py-2 text-xl font-bold">
          <Repeat className="size-6" aria-hidden />
          {t('kds.again')}
        </p>
      )}
      {ticket.forChildren && <p className="bg-warn-soft px-3 py-1 text-xl font-bold">{t('kds.children')}</p>}
      {ticket.rush && !ticket.again && !ticket.forChildren && (
        <p className="flex items-center gap-2 bg-warn-soft px-3 py-1 font-semibold">
          <Zap className="size-5" aria-hidden />
          {t('kds.rush')}
        </p>
      )}
      {ticket.allergies.length > 0 && (
        <p className="flex items-center gap-2 bg-danger px-3 py-2 text-xl font-bold text-on-danger">
          <TriangleAlert className="size-7 shrink-0" aria-hidden />
          {t('allergy.kitchen', { allergens: words.allergens(ticket.allergies) })}
        </p>
      )}
      {ticket.note && (
        <p
          className={cx(
            'px-3 pt-2 font-medium whitespace-pre-line',
            mentionsAllergy(ticket.note) && 'bg-danger py-2 text-xl font-bold text-on-danger',
          )}
        >
          {ticket.note}
        </p>
      )}
      <ul className="flex-1 divide-y divide-line">
        {ticket.lines.map((line) => (
          <li key={line.id} className="flex items-stretch">
            <button
              type="button"
              disabled={line.cancelled || ticket.state === 'held' || unseen}
              aria-pressed={line.ready}
              onClick={() => onLine(line.id, !line.ready)}
              className={cx(
                'flex min-h-14 min-w-0 flex-1 gap-3 px-3 py-2 text-start',
                line.ready && 'text-ink-soft',
                line.allergyConflicts.length > 0 && 'bg-danger-soft',
              )}
            >
              <span className="text-2xl font-semibold num">{qtyText(line)}</span>
              <span className={cx('min-w-0 flex-1', line.cancelled && 'line-through')}>
                <span className="block text-xl font-semibold">{localName(line)}</span>
                {otherName(line) && (
                  <span className="block text-lg" dir="auto">
                    {otherName(line)}
                  </span>
                )}
                {line.options.length > 0 && (
                  <span className="block text-lg">{optionsText(line.options)}</span>
                )}
                {otherOptions(line.options) && (
                  <span className="block text-base text-ink-soft" dir="auto">
                    {otherOptions(line.options)}
                  </span>
                )}
                {line.holds.length > 0 && (
                  <span className="block text-lg font-bold uppercase">
                    {line.holds.map((h) => t(`line.holds_${h}`)).join(' · ')}
                  </span>
                )}
                {line.leaveOut.length > 0 && (
                  <span className="block text-lg font-semibold">
                    {t('line.leave_out', { what: line.leaveOut.map(words.tag).join(t('list_comma')) })}
                  </span>
                )}
                {line.note && (
                  <span
                    className={cx(
                      'block text-lg font-semibold',
                      mentionsAllergy(line.note) && 'font-bold text-danger',
                    )}
                  >
                    {line.note}
                  </span>
                )}
                {line.allergyConflicts.length > 0 && (
                  <span className="block font-bold text-danger">
                    {t(line.allergyConfirmedBy ? 'allergy.confirmed' : 'allergy.unconfirmed', {
                      allergens: words.allergens(line.allergyConflicts),
                      name: line.allergyConfirmedBy ?? '',
                    })}
                  </span>
                )}
                {line.startAfterMinutes !== null &&
                  !line.ready &&
                  !line.cancelled &&
                  ticket.state !== 'held' && (
                    <StartWhen ticket={ticket} after={line.startAfterMinutes} now={now} />
                  )}
                <span className="block text-sm text-ink-soft">
                  {[line.seat && t('seat.number', { seat: line.seat }), line.setName]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </span>
              {line.cancelled && <span className="font-semibold text-danger">{t('kds.cancelled')}</span>}
              {line.ready && <Check className="size-6 shrink-0 text-good" aria-label={t('kds.ready')} />}
            </button>
            {onRecipe && !line.cancelled && (
              <button
                type="button"
                onClick={() => onRecipe(line.id)}
                aria-label={t('kds.recipe_of', { name: localName(line) })}
                className="grid min-h-14 w-14 shrink-0 place-items-center border-s border-line"
              >
                <BookOpen className="size-6" aria-hidden />
              </button>
            )}
          </li>
        ))}
      </ul>
      {action && (
        <button
          type="button"
          onClick={onBump}
          className={cx(
            'min-h-16 w-full text-xl font-semibold',
            unseen
              ? 'bg-danger text-on-danger'
              : ticket.state === 'new'
                ? 'bg-sunken'
                : 'bg-brand text-on-brand',
          )}
        >
          {action}
        </button>
      )}
    </article>
  )
}

/** When to start one dish so that it is ready with the rest of its ticket. */
function StartWhen({ ticket, after, now }: { ticket: Ticket; after: number; now: number }) {
  const t = useT('ordering')
  if (!ticket.startedAt) {
    return (
      <span className="block text-lg font-semibold">
        {after === 0 ? t('kds.start_first') : t('kds.start_after', { count: after })}
      </span>
    )
  }
  // The screen's clock moves in steps, so it may still be a moment before the start.
  const started = Date.parse(ticket.startedAt)
  const left = Math.ceil((started + after * 60_000 - Math.max(now, started)) / 60_000)
  return left > 0 ? (
    <span className="block text-lg font-semibold">{t('kds.start_in', { count: left })}</span>
  ) : (
    <span className="mt-1 inline-block rounded-control bg-warn-soft px-2 text-lg font-bold">
      {t('kds.start_now')}
    </span>
  )
}
