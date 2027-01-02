import { type FloorShift, floorApi } from '@mubinflow/contracts'
import { businessDay } from '@mubinflow/core'
import { useSession } from '@/entities/session'
import { useApi } from '@/shared/api'

/** The shift running now by the UAE clock. The small hours still belong to the evening. */
export function shiftNow(): FloorShift {
  const hour = new Date(Date.now() + 4 * 3_600_000).getUTCHours()
  if (hour >= 5 && hour < 12) return 'morning'
  return hour >= 12 && hour < 17 ? 'afternoon' : 'evening'
}

/** The tables of the section the person at the screen was given for this shift. Empty when they have none. */
export function useMyTables(): ReadonlySet<string> {
  const { me, branch } = useSession()
  const sections = useApi(floorApi.getSections, {
    query: { day: businessDay(new Date(), branch.closingHour), shift: shiftNow() },
    live: ['floor'],
  })
  return new Set(
    sections.data?.sections.filter((s) => s.userId === me.user.id).flatMap((s) => s.tableIds) ?? [],
  )
}
