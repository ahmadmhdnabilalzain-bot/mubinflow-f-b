import { devicesApi, orderingApi, type ReplaceableDevice } from '@mubinflow/contracts'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { BecomeSpare, OpenSpares } from '@/features/devices/spare.tsx'
import { keepTaken } from '@/features/ordering/basket.ts'
import { PosHeader } from '@/features/ordering/pos-header.tsx'
import { holder } from '@/features/ordering/unsent.tsx'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, Dialog, EmptyState, LinkButton, PinPad, QueryView, useErrorText } from '@/shared/ui'

interface Done {
  name: string
  orders: string[]
  counter: boolean
  hardware: string[]
}

/** A spare till or tablet carries on where a broken one stopped: its unsent baskets, printers and drawer. */
export default function TakeOverPage() {
  const t = useT('ordering')
  const { me, can } = useSession()
  const errorText = useErrorText('devices')
  const devices = useApi(devicesApi.replaceable, { live: ['devices', 'identity'] })
  const held = useApi(orderingApi.unsentByDevice, { live: ['ordering'] })
  const [asked, setAsked] = useState<ReplaceableDevice | null>(null)
  const [done, setDone] = useState<Done | null>(null)
  const end = useAction(devicesApi.takeOverDevice, {
    refreshes: [devicesApi.replaceable, orderingApi.unsentByDevice],
  })
  // A paired screen takes over. A till is ended only by somebody who takes money, and what is set up for it in
  // particular moves to a till. The server holds the same rules.
  const onScreen = me.device?.kind === 'till' || me.device?.kind === 'waiter'
  const may = (device: ReplaceableDevice) =>
    onScreen &&
    (device.kind !== 'till' || can('payments.take')) &&
    (device.hardware.length === 0 || me.device?.kind === 'till')

  const takeOver = async (device: ReplaceableDevice, pin?: string) => {
    try {
      const { moved, baskets } = await end.mutateAsync({
        body: { deviceId: device.id, holder: holder(), ...(pin ? { pin } : {}) },
      })
      keepTaken(baskets)
      const orders = baskets.flatMap((b) => (b.orderId ? [b.orderId] : []))
      setDone({ name: device.name, orders, counter: orders.length < baskets.length, hardware: moved })
      setAsked(null)
    } catch {
      // The question stays open with what was wrong, so that the PIN can be typed again.
    }
  }
  const failed = end.error
  const close = () => {
    setAsked(null)
    end.reset()
  }

  return (
    <div className="min-h-dvh">
      <PosHeader title={t('takeOver.title')} />
      <main className="mx-auto grid max-w-2xl gap-4 p-4">
        <p className="text-ink-soft">{t('takeOver.intro')}</p>
        <BecomeSpare />
        <OpenSpares />
        {!onScreen && <p className="font-medium">{t('takeOver.not_here')}</p>}
        {done && (
          <section role="status" className="grid gap-3 rounded-card border border-line bg-brand-soft p-4">
            <h2 className="text-lg font-semibold">{t('takeOver.done', { name: done.name })}</h2>
            {done.hardware.length > 0 && (
              <p>{t('takeOver.moved', { list: done.hardware.join(t('takeOver.and')) })}</p>
            )}
            <p>{t('takeOver.baskets', { count: done.orders.length + (done.counter ? 1 : 0) })}</p>
            <div className="flex flex-wrap gap-2">
              {done.counter && (
                <LinkButton size="lg" to="/pos/counter">
                  {t('takeOver.open_counter')}
                </LinkButton>
              )}
              {done.orders.map((id, index) => (
                <LinkButton key={id} size="lg" to={`/pos/order/${id}`}>
                  {t('takeOver.open_order', { number: index + 1 })}
                </LinkButton>
              ))}
              <LinkButton size="lg" variant="secondary" to={can('payments.take') ? '/pos/till' : '/pos'}>
                {t('takeOver.carry_on')}
              </LinkButton>
            </div>
          </section>
        )}
        <QueryView query={devices}>
          {(list) =>
            list.length === 0 ? (
              <EmptyState title={t('takeOver.none')} body={t('takeOver.none_body')} />
            ) : (
              <ul className="grid gap-3">
                {list.map((device) => {
                  const unsent = held.data?.find((h) => h.deviceId === device.id)
                  return (
                    <li
                      key={device.id}
                      aria-label={device.name}
                      className="flex flex-wrap items-center gap-3 rounded-card border border-line bg-surface p-4"
                    >
                      <div className="grid min-w-0 flex-1 gap-1">
                        <span className="text-lg font-semibold">{device.name}</span>
                        <span>
                          {unsent
                            ? t('takeOver.holds', { count: unsent.items, orders: unsent.orders })
                            : t('takeOver.holds_nothing')}
                        </span>
                        {device.hardware.length > 0 && (
                          <span>
                            {t(may(device) ? 'takeOver.has' : 'takeOver.has_but', {
                              list: device.hardware.join(t('takeOver.and')),
                            })}
                          </span>
                        )}
                      </div>
                      <Button size="lg" disabled={!may(device)} onClick={() => setAsked(device)}>
                        {t('takeOver.action')}
                      </Button>
                    </li>
                  )
                })}
              </ul>
            )
          }
        </QueryView>
      </main>
      <Dialog
        open={asked !== null}
        onClose={close}
        title={t('takeOver.confirm_title', { name: asked?.name ?? '' })}
        description={t('takeOver.confirm_body', { name: asked?.name ?? '' })}
        size="sm"
      >
        {asked?.kind === 'till' ? (
          <PinPad
            label={t('takeOver.pin')}
            busy={end.isPending}
            error={failed ? errorText(failed) : undefined}
            onSubmit={(pin) => void takeOver(asked, pin)}
          />
        ) : (
          <div className="grid gap-3">
            {failed && (
              <p role="alert" className="font-medium text-danger">
                {errorText(failed)}
              </p>
            )}
            <Button size="lg" busy={end.isPending} onClick={() => asked && void takeOver(asked)}>
              {t('takeOver.action')}
            </Button>
          </div>
        )}
      </Dialog>
    </div>
  )
}
