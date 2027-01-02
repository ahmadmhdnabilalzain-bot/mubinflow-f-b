import { identityApi } from '@mubinflow/contracts'
import { useQueryClient } from '@tanstack/react-query'
import { type FormEvent, useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router'
import { rememberDevice, rememberedDevice } from '@/entities/session'
import { useScanner } from '@/features/devices/use-scanner.ts'
import { useNfcCard } from '@/features/identity/use-card.ts'
import { rememberDeviceId, useRestart } from '@/features/identity/use-restart.ts'
import { call, currentBranchId, useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { Button, EmptyState, ErrorState, Loading, PinPad, TextField, useErrorText } from '@/shared/ui'
import { screenAfterSignIn } from './screen.ts'

/** A till, kitchen screen or waiter tablet: connected once with a code, then people sign in with a PIN. */
export default function DevicePage() {
  const staff = useApi(identityApi.deviceStaff)
  const t = useT('identity')
  if (staff.isPending) return <Loading />
  // The screen that faces the guest has nobody signing in on it.
  if (staff.data && rememberedDevice() === 'customer_display') return <Navigate to="/display" replace />
  return (
    <>
      {staff.data ? (
        <StaffSignIn staff={staff.data} />
      ) : staff.error.status === 401 ? (
        <PairForm />
      ) : (
        <ErrorState error={staff.error} onRetry={() => staff.refetch()} />
      )}
      <p className="mt-10 text-center">
        <Link to="/login" className="font-medium text-brand underline underline-offset-4">
          {t('device.office')}
        </Link>
      </p>
    </>
  )
}

function PairForm() {
  const t = useT('identity')
  const errorText = useErrorText('identity')
  const [code, setCode] = useState('')
  const pair = useAction(identityApi.pairDevice, {
    refreshes: [identityApi.deviceStaff],
    onDone: ({ device }) => {
      rememberDevice(device.kind)
      rememberDeviceId(device.id)
    },
  })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    pair.mutate({ body: { code } })
  }
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">{t('device.title')}</h1>
      <p className="mt-1 mb-6 text-ink-soft">{t('device.intro')}</p>
      <form onSubmit={submit} className="grid gap-4">
        <TextField
          label={t('device.code')}
          inputMode="numeric"
          dir="ltr"
          maxLength={8}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
          error={pair.error ? errorText(pair.error) : undefined}
        />
        <Button type="submit" size="lg" busy={pair.isPending} disabled={code.length !== 8}>
          {t('device.submit')}
        </Button>
      </form>
    </>
  )
}

function StaffSignIn({ staff }: { staff: { id: string; name: string; nameAr: string | null }[] }) {
  const t = useT('identity')
  const localName = useLocalName()
  const errorText = useErrorText('identity')
  const navigate = useNavigate()
  const client = useQueryClient()
  const [chosenId, setChosenId] = useState<string | null>(null)
  const chosen = staff.find((s) => s.id === chosenId)
  const signedIn = async () => {
    client.clear()
    // Who they are decides it. Should asking fail, the home page asks again.
    const me = await call(identityApi.me).catch(() => null)
    const branch = me?.branches.find((b) => b.id === currentBranchId()) ?? me?.branches[0]
    const held = new Set([...(me?.permissions ?? []), ...(me?.branchPermissions[branch?.id ?? ''] ?? [])])
    navigate(screenAfterSignIn(rememberedDevice(), held))
  }
  const login = useAction(identityApi.pinLogin, { onDone: signedIn })
  const card = useAction(identityApi.cardLogin, { onDone: signedIn })
  const byCard = (code: string) => {
    if (!chosen && !card.isPending && !login.isPending) card.mutate({ body: { code } })
  }
  // Also a screen that nobody has signed in on can be told to load again.
  useRestart()
  // A reader types the card's number and presses Enter.
  useScanner(byCard)
  const nfc = useNfcCard(byCard)
  if (chosen) {
    return (
      <div className="grid gap-6">
        <PinPad
          label={t('device.pin', { name: localName(chosen) })}
          busy={login.isPending}
          error={login.error ? errorText(login.error) : undefined}
          onSubmit={(pin) => login.mutate({ body: { userId: chosen.id, pin } })}
        />
        <Button variant="quiet" onClick={() => setChosenId(null)}>
          {t('device.other')}
        </Button>
      </div>
    )
  }
  return (
    <>
      <h1 className="mb-2 text-center text-2xl font-semibold tracking-tight">{t('device.who')}</h1>
      <p className="mb-5 text-center text-ink-soft">{t('device.or_card')}</p>
      {card.error && (
        <p role="alert" className="mb-4 text-center font-medium text-danger">
          {errorText(card.error)}
        </p>
      )}
      {nfc.supported && (
        <div className="mb-4 grid justify-items-center gap-2">
          <Button size="lg" variant="secondary" onClick={() => void nfc.start()}>
            {t(nfc.waiting ? 'device.hold_card' : 'device.read_card')}
          </Button>
          {nfc.refused && <p className="text-danger">{t('device.nfc_refused')}</p>}
        </div>
      )}
      {staff.length === 0 && <EmptyState title={t('device.none')} />}
      <ul className="grid grid-cols-2 gap-3">
        {staff.map((person) => (
          <li key={person.id}>
            <Button variant="secondary" size="lg" className="w-full" onClick={() => setChosenId(person.id)}>
              {localName(person)}
            </Button>
          </li>
        ))}
      </ul>
    </>
  )
}
