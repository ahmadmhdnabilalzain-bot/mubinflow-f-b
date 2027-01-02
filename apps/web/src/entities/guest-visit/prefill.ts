// A plain request and types only: the guests' small app for old phones imports this too.
import type { GuestPrefill } from '@mubinflow/contracts'
import { accountSessions } from './index.ts'

/** Name, mobile and allergies of the guest signed in with this branch's company. Null when nobody is. */
export async function signedInGuest(branchId: string): Promise<GuestPrefill | null> {
  for (const session of accountSessions()) {
    const answer = await fetch(`/api/my-at/${encodeURIComponent(branchId)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ session }),
    }).catch(() => null)
    // A sign-in of another venue, or one that has ended, is passed over.
    if (answer?.ok) return (await answer.json()) as GuestPrefill
  }
  return null
}
