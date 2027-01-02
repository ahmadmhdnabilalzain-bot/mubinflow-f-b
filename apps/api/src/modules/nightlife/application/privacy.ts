import type { Ctx } from "../../../platform/context.ts";

/**
 * A guest's number for the night staff. Whoever may browse guests or plans the nights sees it whole; the others see
 * the end of it, which tells two guests apart without letting anybody take the list home.
 */
export function guestPhone(ctx: Ctx, phone: string | null): string | null {
  if (!phone || ctx.can("guests.view") || ctx.can("nightlife.manage"))
    return phone;
  return `•••• ${phone.slice(-4)}`;
}
