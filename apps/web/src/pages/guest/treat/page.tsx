import { useParams, useSearchParams } from 'react-router'
import { GuestShell } from '@/features/reservations/guest-shell'
import { Bought } from './bought.tsx'
import { Buy } from './buy.tsx'
import { Gift } from './gift.tsx'

/** One address: choosing and paying, the buyer coming back, and the friend opening the link. */
export default function TreatPage() {
  const { branchId = '' } = useParams()
  const [search] = useSearchParams()
  const treat = search.get('treat')
  const gift = search.get('gift')
  return (
    <GuestShell>
      {gift ? (
        <Gift branchId={branchId} token={gift} />
      ) : treat ? (
        <Bought branchId={branchId} id={treat} />
      ) : (
        <Buy branchId={branchId} />
      )}
    </GuestShell>
  )
}
