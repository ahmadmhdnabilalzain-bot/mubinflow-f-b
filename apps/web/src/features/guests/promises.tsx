import { guestsApi, type OwedPromise, orderingApi, promisesApi } from '@mubinflow/contracts'
import { Gift } from 'lucide-react'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, Card, Dialog, TextField, useErrorText } from '@/shared/ui'

/** What the house owes this guest, with one tap to say it was given. Used where the guest is served. */
export function Owed({ promises, size = 'lg' }: { promises: OwedPromise[]; size?: 'sm' | 'lg' }) {
  const t = useT('guests')
  const { can } = useSession()
  const errorText = useErrorText('guests')
  const keep = useAction(promisesApi.keep, {
    refreshes: [promisesApi.list, guestsApi.lookup, guestsApi.today, orderingApi.order],
  })
  if (promises.length === 0) return null
  return (
    <ul className="grid gap-2">
      {promises.map((promise) => (
        <li
          key={promise.id}
          className="flex flex-wrap items-center gap-2 rounded-control border border-warn/40 bg-warn-soft px-3 py-2"
        >
          <Gift className="size-5 shrink-0" aria-hidden />
          <span className="min-w-0 flex-1 font-medium">{t('promise.owed', { what: promise.what })}</span>
          {can('guests.find') && (
            <Button
              variant="secondary"
              size={size === 'lg' ? 'lg' : 'sm'}
              className="print:hidden"
              busy={keep.isPending && keep.variables?.params?.id === promise.id}
              onClick={() => keep.mutate({ params: { id: promise.id } })}
            >
              {t('promise.keep')}
            </Button>
          )}
        </li>
      ))}
      {keep.error && (
        <li className="text-danger" role="alert">
          {errorText(keep.error)}
        </li>
      )}
    </ul>
  )
}

/** On the profile: what is owed, and a button to promise something. */
export function PromiseCard({ guestId }: { guestId: string }) {
  const t = useT('guests')
  const format = useFormat()
  const { can } = useSession()
  const [making, setMaking] = useState(false)
  const open = useApi(promisesApi.list, { query: { show: 'open', guestId }, live: ['guests'] })
  const owed = open.data ?? []
  return (
    <Card title={t('promise.title')}>
      <div className="grid gap-3">
        {owed.length === 0 ? (
          <p className="text-ink-soft">{t('promise.none_for_guest')}</p>
        ) : (
          <>
            <Owed promises={owed} size="sm" />
            <p className="text-sm text-ink-soft">
              {owed
                .map((p) => t('promise.made_by', { name: p.madeBy, day: format.date(p.madeAt) }))
                .join(' · ')}
            </p>
          </>
        )}
        {can('guests.promise') && (
          <div>
            <Button variant="secondary" onClick={() => setMaking(true)}>
              {t('promise.make')}
            </Button>
          </div>
        )}
      </div>
      {making && <MakePromise guestId={guestId} onClose={() => setMaking(false)} />}
    </Card>
  )
}

function MakePromise({ guestId, onClose }: { guestId: string; onClose: () => void }) {
  const t = useT('guests')
  const errorText = useErrorText('guests')
  const [what, setWhat] = useState('')
  const [validUntil, setValidUntil] = useState('')
  const make = useAction(promisesApi.make, { refreshes: [promisesApi.list], onDone: onClose })
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('promise.make')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          <Button
            busy={make.isPending}
            disabled={what.trim().length < 3}
            onClick={() => make.mutate({ body: { guestId, what, validUntil: validUntil || null } })}
          >
            {t('promise.write')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <TextField
          label={t('promise.what')}
          hint={t('promise.what_hint')}
          value={what}
          onChange={(e) => setWhat(e.target.value)}
        />
        <TextField
          label={t('promise.until')}
          type="date"
          value={validUntil}
          onChange={(e) => setValidUntil(e.target.value)}
        />
        {make.error && (
          <p className="text-danger" role="alert">
            {errorText(make.error)}
          </p>
        )}
      </div>
    </Dialog>
  )
}
