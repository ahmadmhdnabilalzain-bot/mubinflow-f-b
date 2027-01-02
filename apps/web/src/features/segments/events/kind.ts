import { cateringApi, type EventsApi, privateEventsApi } from '@mubinflow/contracts'
import { createContext, useContext } from 'react'

/** Catering away from the venue and private events in it are the same work at two addresses. */
export interface EventKind {
  api: EventsApi
  path: '/catering' | '/private-events'
  atVenue: boolean
}

export const CATERING_EVENTS: EventKind = { api: cateringApi, path: '/catering', atVenue: false }
export const PRIVATE_EVENTS: EventKind = { api: privateEventsApi, path: '/private-events', atVenue: true }

const Context = createContext<EventKind>(CATERING_EVENTS)
export const EventKindProvider = Context.Provider
export const useEventKind = () => useContext(Context)
