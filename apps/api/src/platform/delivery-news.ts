/**
 * Where a guest's delivery stands, told by whoever carries it. Ordering owns the guest's page but not the drivers, so
 * the module that does says how to ask.
 */
import type { Ctx } from './context.ts'

export type DeliveryNews = 'out' | 'delivered' | 'failed' | null

let source: (ctx: Ctx, orderId: string) => Promise<DeliveryNews> = async () => null

export function useDeliveryNews(ask: typeof source): void {
  source = ask
}

export const deliveryNews = (ctx: Ctx, orderId: string) => source(ctx, orderId)
