import EventDetail from '@/features/segments/events/detail.tsx'
import { CATERING_EVENTS, EventKindProvider } from '@/features/segments/events/kind.ts'

export default function Page() {
  return (
    <EventKindProvider value={CATERING_EVENTS}>
      <EventDetail />
    </EventKindProvider>
  )
}
