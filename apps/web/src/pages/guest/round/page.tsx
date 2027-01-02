import { useParams, useSearchParams } from 'react-router'
import { GuestShell } from '@/features/reservations/guest-shell'
import { Host } from './host.tsx'
import { Join } from './join.tsx'
import { Start } from './start.tsx'

/** One address: starting a round, following it, and choosing for it. */
export default function RoundPage() {
  const { branchId = '' } = useParams()
  const [search] = useSearchParams()
  const host = search.get('host')
  const join = search.get('join')
  return (
    <GuestShell>
      {host ? (
        <Host branchId={branchId} token={host} />
      ) : join ? (
        <Join branchId={branchId} token={join} pick={search.get('pick')} />
      ) : (
        <Start branchId={branchId} />
      )}
    </GuestShell>
  )
}
