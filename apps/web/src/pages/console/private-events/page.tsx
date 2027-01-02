import { EventKindProvider, PRIVATE_EVENTS } from '@/features/segments/events/kind.ts'
import EventList from '@/features/segments/events/list.tsx'

export default function Page() {
  return (
    <EventKindProvider value={PRIVATE_EVENTS}>
      <EventList />
    </EventKindProvider>
  )
}
