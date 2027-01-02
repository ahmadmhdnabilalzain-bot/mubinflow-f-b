import { guestOrderingApi } from '@mubinflow/contracts'
import { Bell } from 'lucide-react'
import { useNavigate } from 'react-router'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button } from '@/shared/ui'

/** What the guests' phones ask of the floor: calls from tables, today's code and the online shop's pause button. */
export function GuestDesk() {
  const t = useT('ordering')
  const format = useFormat()
  const navigate = useNavigate()
  const desk = useApi(guestOrderingApi.desk, { live: ['ordering.calls'], every: 30_000 })
  const done = useAction(guestOrderingApi.answerCall, { refreshes: [guestOrderingApi.desk] })
  const pause = useAction(guestOrderingApi.pauseShop, { refreshes: [guestOrderingApi.desk] })
  const slow = useAction(guestOrderingApi.slowShop, { refreshes: [guestOrderingApi.desk] })
  const hold = useAction(guestOrderingApi.pauseGuests, { refreshes: [guestOrderingApi.desk] })
  const data = desk.data
  if (!data) return null
  const ways = (['table', 'kiosk'] as const).flatMap((place) => {
    const state = place === 'table' ? data.tables : data.kiosk
    return state ? [{ place, state }] : []
  })
  // The switches for ordering stand apart, so that the box of what waits goes away when nothing does.
  const switches = ways.length > 0 && (
    <section aria-label={t('desk.switches')} className="mb-4 flex flex-wrap gap-3">
      {ways.map(({ place, state }) => (
        <Button
          key={place}
          size="lg"
          variant="secondary"
          busy={hold.isPending}
          onClick={() => hold.mutate({ body: { place, paused: state === 'open' } })}
        >
          {t(`desk.${state === 'open' ? 'pause' : 'resume'}_${place}`)}
        </Button>
      ))}
    </section>
  )
  if (data.calls.length === 0 && !data.todayCode && data.shop === 'off') return switches || null
  return (
    <>
      {switches}
      <section aria-label={t('desk.title')} className="mb-4 grid gap-2">
        {data.calls.map((call) => (
          <div
            key={call.id}
            className="flex flex-wrap items-center gap-3 rounded-card border-2 border-warn bg-warn-soft p-3"
          >
            <Bell className="size-5" aria-hidden />
            <p className="me-auto text-lg font-semibold">
              {t(`desk.${call.kind}`, { table: call.tableName })}
              <span className="ms-2 text-sm font-normal num">{format.time(call.at)}</span>
            </p>
            {call.orderId && (
              <Button size="lg" variant="secondary" onClick={() => navigate(`/pos/order/${call.orderId}`)}>
                {t('desk.open')}
              </Button>
            )}
            <Button size="lg" onClick={() => done.mutate({ params: { id: call.id } })}>
              {t('desk.done')}
            </Button>
          </div>
        ))}
        <div className="flex flex-wrap items-center gap-3">
          {data.todayCode && (
            <p className="me-auto">
              {t('guests.today_code')} <strong className="text-2xl num">{data.todayCode}</strong>
            </p>
          )}
          {data.shop === 'busy' && <p className="font-semibold">{t('desk.online_busy')}</p>}
          {(data.shop === 'open' || data.shop === 'busy') && (
            <Button
              size="lg"
              variant="secondary"
              busy={slow.isPending}
              onClick={() => slow.mutate({ body: { busy: data.shop === 'open' } })}
            >
              {t(data.shop === 'open' ? 'desk.slow_online' : 'desk.normal_online')}
            </Button>
          )}
          {data.shop !== 'off' && (
            <Button
              size="lg"
              variant="secondary"
              busy={pause.isPending}
              onClick={() => pause.mutate({ body: { paused: data.shop !== 'paused' } })}
            >
              {t(data.shop === 'paused' ? 'desk.resume_online' : 'desk.pause_online')}
            </Button>
          )}
        </div>
      </section>
    </>
  )
}
