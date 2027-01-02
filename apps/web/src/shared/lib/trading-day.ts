import { businessDay } from '@mubinflow/core'

/** Set by the session from the branch in use. Five in the morning until it is known. */
let closingHour = 5

export const setClosingHour = (hour: number) => {
  closingHour = hour
}

/** The trading day now. After midnight the day that is closing is still yesterday. */
export const tradingDay = (): string => businessDay(new Date(), closingHour)
