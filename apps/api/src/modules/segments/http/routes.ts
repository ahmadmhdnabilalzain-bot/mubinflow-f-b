import { hotelApi } from '@mubinflow/contracts'
import type { Implement } from '../../../platform/http.ts'
import * as beach from '../application/beach.ts'
import * as hotel from '../application/hotel.ts'

export function segmentsRoutes(implement: Implement): void {
  implement(hotelApi.settings, (ctx) => hotel.hotelSettings(ctx))
  implement(hotelApi.saveSettings, (ctx, { body }) => hotel.saveHotelSettings(ctx, body))
  implement(hotelApi.packages, (ctx) => hotel.listPackages(ctx))
  implement(hotelApi.savePackage, (ctx, { params, body }) => hotel.savePackage(ctx, params.id, body))
  implement(hotelApi.room, (ctx, { params }) => hotel.lookUpRoom(ctx, params.room))
  implement(hotelApi.chargeRoom, (ctx, { params, body }) => hotel.chargeRoom(ctx, params.id, body))
  implement(hotelApi.chargePackage, (ctx, { params, body }) => hotel.chargePackage(ctx, params.id, body))
  implement(hotelApi.postings, (ctx, { query }) => hotel.listPostings(ctx, query.day))
  implement(hotelApi.retryPosting, (ctx, { params, body }) => hotel.retryPosting(ctx, params.id, body))
  implement(hotelApi.beachDay, (ctx, { query }) => beach.beachDay(ctx, query.day))
  implement(hotelApi.saveSpot, (ctx, { params, body }) => beach.saveSpot(ctx, params.id, body))
  implement(hotelApi.book, (ctx, { params, body }) => beach.bookSpot(ctx, params.id, body))
  implement(hotelApi.setBookingStatus, (ctx, { params, body }) =>
    beach.setBookingStatus(ctx, params.id, body),
  )
}
