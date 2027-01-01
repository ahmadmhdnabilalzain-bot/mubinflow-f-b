import { type ClockState, peopleApi } from '@mubinflow/contracts'
import { Coffee, LogIn, LogOut, Play } from 'lucide-react'
import { useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, QueryView, useErrorText } from '@/shared/ui'
import { useDuration } from './common.tsx'

type Kind = 'in' | 'out' | 'break_start' | 'break_end'
const NEXT: Record<ClockState['status'], Kind[]> = {
  out: ['in'],
  in: ['out', 'break_start'],
  break: ['break_end', 'out'],
}
const ICON = { in: LogIn, out: LogOut, break_start: Coffee, break_end: Play }

const location = () =>
  new Promise<{ latitude: number; longitude: number } | null>((resolve) =>
    navigator.geolocation
      ? navigator.geolocation.getCurrentPosition(
          (p) => resolve({ latitude: p.coords.latitude, longitude: p.coords.longitude }),
          () => resolve(null),
          { enableHighAccuracy: true, timeout: 8000 },
        )
      : resolve(null),
  )

/** The two big buttons of the day. Shows only what can be done now. */
export function ClockPanel({ onDone }: { onDone?: (name: string, kind: Kind) => void }) {
  const t = useT('people')
  const localName = useLocalName()
  const format = useFormat()
  const duration = useDuration()
  const errorText = useErrorText('people')
  const state = useApi(peopleApi.clockState, { live: ['people.attendance'] })
  const clock = useAction(peopleApi.clock, { refreshes: [peopleApi.clockState, peopleApi.myHours] })
  const [locating, setLocating] = useState(false)
  const press = async (kind: Kind, current: ClockState) => {
    setLocating(true)
    const where = current.canClock === 'phone' ? await location() : null
    setLocating(false)
    clock.mutate(
      { body: { kind, location: where } },
      { onSuccess: (next) => next.staff && onDone?.(localName(next.staff), kind) },
    )
  }
  return (
    <QueryView query={state}>
      {(now) =>
        !now.staff ? (
          <p className="text-center text-ink-soft">{t('clock.noFile')}</p>
        ) : (
          <div className="grid gap-3 text-center">
            <p className="text-xl font-semibold">{localName(now.staff)}</p>
            <p className="text-lg">
              {now.since
                ? t(now.status === 'break' ? 'clock.isBreak' : 'clock.isIn', { time: format.time(now.since) })
                : t('clock.isOut')}
            </p>
            <p className="text-ink-soft">
              {t('clock.today', { time: duration(now.workedMinutes) })}
              {now.todayShift && (
                <span className="block">
                  {t('clock.shift', { from: now.todayShift.from, to: now.todayShift.to })}
                </span>
              )}
            </p>
            {clock.error && (
              <p role="alert" className="text-danger">
                {errorText(clock.error)}
              </p>
            )}
            {now.canClock === 'no' ? (
              <p className="rounded-control bg-sunken p-3">{t('clock.useDevice')}</p>
            ) : (
              (now.elsewhere && now.status === 'out' ? (['in', 'out'] as const) : NEXT[now.status]).map(
                (kind, i) => {
                  const Icon = ICON[kind]
                  return (
                    <Button
                      key={kind}
                      size="lg"
                      variant={i === 0 ? 'primary' : 'secondary'}
                      busy={locating || clock.isPending}
                      icon={<Icon className="size-6 rtl:-scale-x-100" aria-hidden />}
                      onClick={() => press(kind, now)}
                    >
                      {t(`clock.${kind}`)}
                    </Button>
                  )
                },
              )
            )}
          </div>
        )
      }
    </QueryView>
  )
}
