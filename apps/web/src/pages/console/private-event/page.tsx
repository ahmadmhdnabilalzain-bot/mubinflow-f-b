import EventDetail from '@/features/segments/events/detail.tsx'
import { EventKindProvider, PRIVATE_EVENTS } from '@/features/segments/events/kind.ts'

export default function Page() {
  return (
    <EventKindProvider value={PRIVATE_EVENTS}>
      <EventDetail />
    </EventKindProvider>
  )
}
