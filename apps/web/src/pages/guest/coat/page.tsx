import { cloakPublicApi } from '@mubinflow/contracts'
import { useParams } from 'react-router'
import { GuestShell } from '@/features/reservations/guest-shell'
import { useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { EmptyState, Loading } from '@/shared/ui'

/** The cloakroom ticket on the guest's phone: the number to say, or this page to show. */
export default function CoatPage() {
  const { branchId = '', token = '' } = useParams()
  const t = useT('nightlife')
  const name = useLocalName()
  const coat = useApi(cloakPublicApi.status, { params: { branchId, token }, every: 15_000 })
  const c = coat.data
  return (
    <GuestShell>
      {coat.error ? (
        <EmptyState title={t('cloak.guest.none')} />
      ) : !c ? (
        <Loading />
      ) : (
        <div className="grid justify-items-center gap-3 text-center">
          <h1 className="text-2xl font-semibold">
            <bdi>{name({ name: c.venueName, nameAr: c.venueNameAr })}</bdi>
          </h1>
          <p className="text-5xl font-semibold num">{c.number}</p>
          <p className="text-lg">
            {t('cloak.items')}: <span className="num">{c.items}</span>
          </p>
          <p className="text-xl font-semibold" role="status">
            {t(c.handedBack ? 'cloak.guest.back' : 'cloak.guest.held')}
          </p>
        </div>
      )}
    </GuestShell>
  )
}
