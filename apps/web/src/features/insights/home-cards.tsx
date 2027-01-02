import type { OwnerHome } from '@mubinflow/contracts'
import { type FormEvent, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useReach } from '@/entities/reach'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, TextField } from '@/shared/ui'

const CARD = 'grid gap-1 rounded-card border border-line bg-surface p-4'

/** Profit while it is still today, with the whole of yesterday beside it so that the figure can be judged. */
export function ProfitSoFar({ home }: { home: OwnerHome }) {
  const t = useT('insights')
  const format = useFormat()
  // Not a whole day while a branch has not sent its sales.
  const complete = (useReach()?.missing.length ?? 0) === 0
  if (!home.profit) return null
  const before = home.yesterday?.profitFils
  return (
    <section className={CARD} data-testid="profit">
      <p className="text-ink-soft">{t('home.profit_today')}</p>
      <p className={`text-2xl font-semibold num ${home.profit.netFils < 0 ? 'text-danger' : ''}`}>
        {format.money(home.profit.netFils)}
      </p>
      {before !== null && before !== undefined && (
        <p className="text-sm">{t('home.profit_yesterday', { amount: format.money(before) })}</p>
      )}
      <p className="text-sm text-ink-soft">
        {home.profit.dayShareBp < 10_000
          ? t('home.so_far', { percent: format.percent(home.profit.dayShareBp) })
          : complete && t('home.whole_day')}
        {home.profit.wagesFrom === 'books' && home.profit.staffEstimated && ` ${t('home.staff_estimated')}`}
      </p>
      <Parts profit={home.profit} salesFils={home.profit.salesFils} />
    </section>
  )
}

/** What the figure is made of, what is only an estimate and one thing to do. */
function Parts({ profit, salesFils }: { profit: NonNullable<OwnerHome['profit']>; salesFils: number }) {
  const t = useT('insights')
  const format = useFormat()
  const estimate = ` (${t('home.estimate')})`
  const parts = [
    { label: t('home.part_sales'), fils: salesFils },
    {
      label: t('home.part_food') + (profit.foodEstimated ? estimate : ''),
      fils: 0 - profit.foodFils,
    },
    {
      label:
        t(profit.wagesFrom === 'clock' ? 'home.part_wages_clock' : 'home.part_wages') +
        (profit.staffEstimated ? estimate : ''),
      fils: 0 - profit.wagesFils,
    },
    { label: t('home.part_fixed'), fils: 0 - profit.fixedFils },
    { label: t('home.part_fees') + (profit.feesEstimated ? estimate : ''), fils: 0 - profit.feesFils },
    ...(profit.cashFils === 0
      ? []
      : [
          {
            label: t(profit.cashFils < 0 ? 'home.part_cash_over' : 'home.part_cash_short'),
            fils: 0 - profit.cashFils,
          },
        ]),
  ]
  return (
    <>
      <dl className="grid grid-cols-[1fr_auto] gap-x-3 border-line border-t pt-2 text-sm">
        {parts.map((part) => (
          <div key={part.label} className="contents">
            <dt>{part.label}</dt>
            <dd className="num text-end">
              <bdi>{format.money(part.fils)}</bdi>
            </dd>
          </div>
        ))}
      </dl>
      {profit.hint && (
        <p className="text-sm font-medium">
          {t('home.hint_send_home', {
            job: t(`people:job.${profit.hint.job}` as 'home.part_sales'),
            time: profit.hint.at,
            amount: format.money(profit.hint.savesFils),
          })}
        </p>
      )}
    </>
  )
}

/** At what time today the day has paid for itself: the whole day's wages and running costs, covered by what sells. */
export function BreakEvenClock({ home }: { home: OwnerHome }) {
  const t = useT('insights')
  const format = useFormat()
  const profit = home.profit
  if (!profit) return null
  const even = profit.breakEven
  const time = even?.reachedAt ?? even?.expectedAt
  return (
    <section className={CARD} data-testid="clock">
      <h2 className="font-semibold">{t('clock.title')}</h2>
      {!even ? (
        <p>{t('home.even_unknown')}</p>
      ) : (
        <>
          {time && (
            <p className="text-3xl font-semibold num">
              <bdi dir="ltr">{time}</bdi>
            </p>
          )}
          <p>
            {even.reachedAt
              ? t('clock.reached')
              : even.expectedAt
                ? t('clock.expected', { count: even.usualDays })
                : even.usualDays < 2
                  ? t('clock.unknown')
                  : t('clock.unlikely')}
          </p>
          <p className="text-sm text-ink-soft">
            {even.reachedAt
              ? t('clock.needed', { amount: format.money(even.salesFils) })
              : t('home.even_needs', {
                  amount: format.money(even.salesFils),
                  more: format.money(Math.max(0, even.salesFils - profit.salesFils)),
                })}
          </p>
        </>
      )}
    </section>
  )
}

export function Yesterday({ home }: { home: OwnerHome }) {
  const t = useT('insights')
  const format = useFormat()
  const localName = useLocalName()
  const day = home.yesterday
  if (!day) return null
  return (
    <section className={CARD} data-testid="yesterday">
      <h2 className="font-semibold">{t('home.yesterday')}</h2>
      <p>
        {t('home.yesterday_sales', { amount: format.money(day.salesFils), count: day.orders })}
        {day.best && ` ${t('home.yesterday_best', { dish: localName(day.best) })}`}
      </p>
      {day.voids > 0 && (
        <p className="text-sm text-ink-soft">
          {t('home.yesterday_voids', { count: day.voids, amount: format.money(day.voidsFils) })}
        </p>
      )}
      <Link className="text-sm text-brand underline" to="/reports/summaries">
        {t('home.summary_link')}
      </Link>
    </section>
  )
}

/** What the rest of the day is expected to bring. */
export function Tonight({ home }: { home: OwnerHome }) {
  const t = useT('insights')
  const format = useFormat()
  const { tonight } = home
  return (
    <section className={CARD} data-testid="tonight">
      <h2 className="font-semibold">{t('home.tonight')}</h2>
      <p>
        {tonight.bookings === 0
          ? t('home.no_bookings')
          : t('home.bookings', { count: tonight.bookings, guests: tonight.bookedGuests })}
        {tonight.bookedValueFils !== null &&
          tonight.bookedValueFils > 0 &&
          ` ${t('home.bookings_value', { amount: format.money(tonight.bookedValueFils) })}`}
      </p>
      <p>
        {tonight.expectedFils === null
          ? t('home.expected_unknown')
          : t('home.expected', { amount: format.money(tonight.expectedFils), count: tonight.basedOn })}
      </p>
    </section>
  )
}

export function Staff({ home }: { home: OwnerHome }) {
  const t = useT('insights')
  const localName = useLocalName()
  const { staff } = home
  if (!staff) return null
  return (
    <section className={CARD} data-testid="staff-now">
      <h2 className="font-semibold">{t('home.staff')}</h2>
      {staff.here + staff.expected + staff.missing.length === 0 ? (
        <p>{t('home.no_rota')}</p>
      ) : (
        <p>{t('home.staff_now', { here: staff.here, expected: staff.expected })}</p>
      )}
      {staff.missing.length > 0 && (
        <ul className="text-warn">
          {staff.missing.map((s) => (
            <li key={`${s.name}${s.from}`}>{t('home.missing', { name: localName(s), from: s.from })}</li>
          ))}
        </ul>
      )}
      <Link className="text-sm text-brand underline" to="/team/attendance">
        {t('home.attendance_link')}
      </Link>
    </section>
  )
}

/** The suggested actions waiting and a question box, both one step away. */
export function ActAndAsk({ home }: { home: OwnerHome }) {
  const t = useT('insights')
  const format = useFormat()
  const navigate = useNavigate()
  const [question, setQuestion] = useState('')
  const ask = (event: FormEvent) => {
    event.preventDefault()
    navigate(`/reports/ask?q=${encodeURIComponent(question.trim())}`)
  }
  return (
    <section className={`${CARD} gap-3`} data-testid="act">
      {home.actions && home.actions.count > 0 && (
        <Link className="font-medium text-brand underline" to="/reports/actions">
          {t('home.actions', { count: home.actions.count, amount: format.money(home.actions.worthFils) })}
        </Link>
      )}
      <form className="flex flex-wrap items-end gap-2" onSubmit={ask}>
        <div className="min-w-0 flex-1">
          <TextField label={t('home.ask')} value={question} onChange={(e) => setQuestion(e.target.value)} />
        </div>
        <Button type="submit" variant="secondary" disabled={question.trim().length < 2}>
          {t('ask.button')}
        </Button>
      </form>
    </section>
  )
}
