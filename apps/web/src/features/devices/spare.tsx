import { devicesApi, orderingApi, type Spare } from '@mubinflow/contracts'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { keepTaken } from '@/features/ordering/basket.ts'
import { Chip } from '@/features/ordering/choice-chip.tsx'
import { holder } from '@/features/ordering/unsent.tsx'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, Dialog, PinPad, useErrorText } from '@/shared/ui'

/** A new sign-in or a changed screen: everything is read afresh, from the till's own page. */
const startAfresh = (path: string) => window.location.assign(path)

/** Any phone becomes the spare till: which till it stands in for, and a manager's PIN. */
export function BecomeSpare() {
  const t = useT('devices')
  const { me } = useSession()
  const errorText = useErrorText('devices')
  const devices = useApi(devicesApi.replaceable)
  const spares = useApi(devicesApi.spares, { live: ['devices'] })
  const [open, setOpen] = useState(false)
  const [till, setTill] = useState<string | null>(null)
  const become = useAction(devicesApi.becomeSpare, { refreshes: [orderingApi.unsentByDevice] })
  // A till takes over on the list below; this is for a phone, or a waiter's tablet.
  if (me.device && me.device.kind !== 'waiter') return null
  if (spares.data?.some((s) => s.here)) return null
  const tills = (devices.data ?? []).filter((d) => d.kind === 'till')
  const make = async (pin: string) => {
    try {
      const made = await become.mutateAsync({
        body: { ...(till ? { deviceId: till } : {}), holder: holder(), pin },
      })
      keepTaken(made.baskets)
      startAfresh('/pos/till')
    } catch {
      // The question stays open with what was wrong, so that the PIN can be typed again.
    }
  }
  return (
    <section className="grid justify-items-start gap-2 rounded-card border-2 border-brand bg-surface p-4">
      <h2 className="text-lg font-semibold">{t('spare.title')}</h2>
      <p>{t('spare.intro')}</p>
      <Button size="lg" onClick={() => setOpen(true)}>
        {t('spare.make')}
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={t('spare.make')} size="sm">
        <div className="grid gap-3">
          <fieldset className="flex flex-wrap gap-2">
            <legend className="mb-2 font-semibold">{t('spare.which')}</legend>
            {tills.map((d) => (
              <Chip key={d.id} on={till === d.id} onClick={() => setTill(d.id)}>
                <bdi>{d.name}</bdi>
              </Chip>
            ))}
            <Chip on={till === null} onClick={() => setTill(null)}>
              {t('spare.one_more')}
            </Chip>
          </fieldset>
          <PinPad
            label={t('spare.pin')}
            busy={become.isPending}
            error={become.error ? errorText(become.error) : undefined}
            onSubmit={(pin) => void make(pin)}
          />
        </div>
      </Dialog>
    </section>
  )
}

/** The screens standing in now, each with the button for when its till is back. */
export function OpenSpares() {
  const t = useT('devices')
  const errorText = useErrorText('devices')
  const spares = useApi(devicesApi.spares, { live: ['devices'] })
  const [ending, setEnding] = useState<Spare | null>(null)
  const end = useAction(devicesApi.endSpare, { refreshes: [devicesApi.spares, devicesApi.replaceable] })
  const close = () => {
    setEnding(null)
    end.reset()
  }
  const giveBack = async (spare: Spare, pin: string) => {
    try {
      await end.mutateAsync({ params: { id: spare.id }, body: { pin } })
      // This very screen stops being a till: what it was before is read afresh.
      if (spare.here) startAfresh('/')
      else close()
    } catch {
      // Stays open with what was wrong.
    }
  }
  if (!spares.data?.length) return null
  return (
    <section aria-label={t('spare.open')} className="grid gap-2">
      <h2 className="text-lg font-semibold">{t('spare.open')}</h2>
      <ul className="grid gap-2">
        {spares.data.map((spare) => (
          <li
            key={spare.id}
            className="flex flex-wrap items-center gap-3 rounded-card border border-line bg-surface p-4"
          >
            <div className="grid min-w-0 flex-1 gap-1">
              <bdi className="font-semibold">{spare.name}</bdi>
              {spare.hardware.length > 0 && (
                <span>{t('spare.has', { list: spare.hardware.join(', ') })}</span>
              )}
            </div>
            <Button size="lg" onClick={() => setEnding(spare)}>
              {t(spare.for ? 'spare.back' : 'spare.stop')}
            </Button>
          </li>
        ))}
      </ul>
      <Dialog
        open={ending !== null}
        onClose={close}
        title={t(ending?.for ? 'spare.back' : 'spare.stop')}
        size="sm"
      >
        <PinPad
          label={t('spare.pin')}
          busy={end.isPending}
          error={end.error ? errorText(end.error) : undefined}
          onSubmit={(pin) => ending && void giveBack(ending, pin)}
        />
      </Dialog>
    </section>
  )
}
