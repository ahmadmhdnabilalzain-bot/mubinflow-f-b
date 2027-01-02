import { hotelApi, paymentsApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { type FormEvent, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { TillHeader } from '@/features/payments/till-header.tsx'
import { CountField } from '@/features/segments/common.tsx'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Button,
  Card,
  LinkButton,
  MoneyField,
  QueryView,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

export default function RoomPage() {
  const { id = '' } = useParams()
  const t = useT('segments')
  const view = useApi(paymentsApi.check, { params: { id }, live: ['payments', 'ordering'] })
  return (
    <div className="flex h-full flex-col">
      <TillHeader title={t('room.charge_to')} />
      <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">
        <div className="mx-auto max-w-lg">
          <QueryView query={view}>
            {(check) =>
              check.status === 'paid' ? (
                <div className="grid gap-4 py-8 text-center" role="status">
                  <p className="text-2xl font-semibold">{t('room.paid')}</p>
                  <LinkButton to="/pos/till" size="lg">
                    {t('room.back_to_till')}
                  </LinkButton>
                </div>
              ) : (
                <Charge checkId={id} openFils={check.openFils} />
              )
            }
          </QueryView>
        </div>
      </div>
    </div>
  )
}

function Charge({ checkId, openFils }: { checkId: string; openFils: number }) {
  const t = useT('segments')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('segments')
  const navigate = useNavigate()
  const [typed, setTyped] = useState('')
  const [room, setRoom] = useState('')
  const [name, setName] = useState('')
  const [tip, setTip] = useState<number | null>(null)
  const [children, setChildren] = useState<number | null>(0)
  // One number per payment, so that trying again never charges twice.
  const [chargeId, setChargeId] = useState(newId)
  const [packageId, setPackageId] = useState(newId)

  const looked = useApi(hotelApi.room, { params: { room }, enabled: room !== '', live: ['segments'] })
  const onError = (e: unknown) => toast('error', errorText(e))
  const refreshes = [paymentsApi.check, hotelApi.room]
  const charge = useAction(hotelApi.chargeRoom, {
    refreshes,
    onDone: () => {
      setChargeId(newId())
      setTip(null)
      toast('done', t('room.charged', { room }))
    },
  })
  const usePackage = useAction(hotelApi.chargePackage, {
    refreshes,
    onDone: (r) => {
      setPackageId(newId())
      toast('done', t('room.package_taken', { amount: format.money(r.usedFils) }))
    },
  })

  const find = (event: FormEvent) => {
    event.preventDefault()
    setRoom(typed.trim())
    setName('')
  }
  const data = room ? looked.data : undefined
  const guest = data?.stay?.guestName ?? name.trim()
  const canCharge = data !== undefined && (!data.connected || data.stay !== null) && guest !== ''

  return (
    <div className="grid gap-4">
      <p className="text-center text-4xl font-bold">
        <span className="block text-base font-medium text-ink-soft">{t('room.to_pay')}</span>
        <span className="num">{format.money(openFils)}</span>
      </p>
      <form onSubmit={find} className="flex items-end gap-2">
        <TextField
          label={t('room.number')}
          className="flex-1 [&_input]:h-14 [&_input]:text-2xl"
          inputMode="numeric"
          dir="ltr"
          autoFocus
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
        />
        <Button type="submit" size="lg" variant="secondary" disabled={!typed.trim()}>
          {t('room.find')}
        </Button>
      </form>
      {looked.isError && room !== '' && (
        <p role="alert" className="text-danger">
          {errorText(looked.error)}
        </p>
      )}
      {data && (
        <Card>
          {data.connected && !data.stay ? (
            <p role="alert" className="text-lg">
              {t('errors.room_not_occupied')}
            </p>
          ) : (
            <div className="grid gap-3">
              {data.stay ? (
                <p className="text-2xl font-semibold">{data.stay.guestName}</p>
              ) : (
                <TextField
                  label={t('room.guest')}
                  hint={t('room.no_system')}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              )}
              {data.packageName && (
                <p>
                  {t('room.package_left', {
                    name: data.packageName,
                    amount: format.money(data.packageLeftFils ?? 0),
                  })}
                </p>
              )}
              {data.childRate && (
                <CountField label={t('hotel.children')} value={children} onChange={setChildren} />
              )}
              {(data.packageLeftFils ?? 0) > 0 && (
                <Button
                  size="lg"
                  variant="secondary"
                  busy={usePackage.isPending}
                  onClick={() =>
                    usePackage.mutate(
                      {
                        params: { id: checkId },
                        body: { paymentId: packageId, room, children: children ?? 0 },
                      },
                      { onError },
                    )
                  }
                >
                  {t('room.use_package', {
                    amount: format.money(Math.min(data.packageLeftFils ?? 0, openFils)),
                  })}
                </Button>
              )}
              <MoneyField label={t('room.tip')} value={tip} onChange={setTip} />
              <Button
                size="lg"
                busy={charge.isPending}
                disabled={!canCharge}
                onClick={() =>
                  charge.mutate(
                    {
                      params: { id: checkId },
                      body: {
                        paymentId: chargeId,
                        room,
                        guestName: guest,
                        amountFils: openFils,
                        tipFils: tip ?? 0,
                      },
                    },
                    { onError },
                  )
                }
              >
                {t('room.charge', { amount: format.money(openFils + (tip ?? 0)), room })}
              </Button>
              {data.stay && <p className="text-sm text-ink-soft">{t('room.sign')}</p>}
            </div>
          )}
        </Card>
      )}
      <Button variant="quiet" size="lg" onClick={() => navigate(`/pos/pay/${checkId}`)}>
        {t('room.other_way')}
      </Button>
    </div>
  )
}
