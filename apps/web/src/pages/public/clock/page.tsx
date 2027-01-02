import { identityApi } from '@mubinflow/contracts'
import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router'
import { MyAnnouncements } from '@/features/people/announcements'
import { ClockPanel } from '@/features/people/clock-panel'
import { StaffLanguagePicker } from '@/features/people/staff-language'
import { useAction, useApi } from '@/shared/api'
import { useHoldStaffLanguage, useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, ErrorState, Loading, PinPad, useErrorText } from '@/shared/ui'

/** The shared screen by the staff door: pick your name, enter your PIN, clock, and it is ready for the next one. */
export default function ClockPage() {
  const t = useT('people')
  const localName = useLocalName()
  const format = useFormat()
  const errorText = useErrorText('identity')
  const client = useQueryClient()
  const staff = useApi(identityApi.deviceStaff)
  const [chosenId, setChosen] = useState<string | null>(null)
  // The screen turns into the chosen person's language, and back when they are done.
  useHoldStaffLanguage(chosenId)
  const [signedIn, setSignedIn] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  const chosen = staff.data?.find((s) => s.id === chosenId)
  const login = useAction(identityApi.pinLogin, { onDone: () => setSignedIn(true) })
  const logout = useAction(identityApi.logout)
  const back = () => {
    if (signedIn) logout.mutate({})
    client.removeQueries({ predicate: (q) => String(q.queryKey[1]).startsWith('/people/me') })
    setSignedIn(false)
    setChosen(null)
    login.reset()
  }
  if (staff.isPending) return <Loading />
  if (!staff.data) {
    return staff.error.status === 401 ? (
      <div className="grid justify-items-center gap-4 text-center">
        <h1 className="text-2xl font-semibold">{t('clock.connect')}</h1>
        <Link to="/device" className="font-medium text-brand underline underline-offset-4">
          {t('clock.connectAction')}
        </Link>
      </div>
    ) : (
      <ErrorState error={staff.error} onRetry={() => staff.refetch()} />
    )
  }
  return (
    <div className="grid gap-5">
      <h1 className="text-center text-2xl font-semibold tracking-tight">{t('clock.title')}</h1>
      {done && !chosen && (
        <p
          role="status"
          className="rounded-card bg-brand-soft p-4 text-center text-lg font-medium text-brand-strong"
        >
          {done}
        </p>
      )}
      {chosen && (
        <div className="flex justify-center">
          <StaffLanguagePicker person={chosen.id} signedIn={signedIn} />
        </div>
      )}
      {!chosen ? (
        <ul className="grid grid-cols-2 gap-3">
          {staff.data.map((person) => (
            <li key={person.id}>
              <Button
                variant="secondary"
                size="lg"
                className="w-full"
                onClick={() => {
                  setDone(null)
                  setChosen(person.id)
                }}
              >
                {localName(person)}
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <>
          {signedIn ? (
            <ClockPanel
              onDone={(name, kind) => {
                setDone(
                  t('clock.done', {
                    name,
                    action: t(`clock.${kind}`),
                    time: format.time(new Date().toISOString()),
                  }),
                )
                back()
              }}
            />
          ) : (
            <PinPad
              label={t('clock.pin', { name: localName(chosen) })}
              busy={login.isPending}
              error={login.error ? errorText(login.error) : undefined}
              onSubmit={(pin) => login.mutate({ body: { userId: chosen.id, pin } })}
            />
          )}
          {signedIn && <MyAnnouncements unreadOnly />}
          <Button variant="quiet" size="lg" onClick={back}>
            {t('clock.back')}
          </Button>
        </>
      )}
    </div>
  )
}
