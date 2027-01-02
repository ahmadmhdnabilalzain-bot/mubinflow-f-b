import { CATERING_EVENTS, EventKindProvider } from '@/features/segments/events/kind.ts'
import EventList from '@/features/segments/events/list.tsx'

export default function Page() {
  return (
    <EventKindProvider value={CATERING_EVENTS}>
      <EventList />
    </EventKindProvider>
  )
}
