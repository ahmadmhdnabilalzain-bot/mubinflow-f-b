import { randomInt } from "node:crypto";
import type { Services } from "../../../platform/services.ts";

/**
 * Keeping an amount on a card for a bar tab. A connected card terminal or payment company puts itself in with
 * setCardHold. Until then staff run the pre-authorisation on their own terminal and type its approval code, and the
 * built-in practice one stands in for development and tests.
 */
export interface CardHold {
  readonly name: "manual" | "test";
  /** Null: the card said no. */
  authorise(input: {
    amountFils: number;
    approvalCode: string | null;
  }): Promise<{ ref: string } | null>;
  /** Takes part of what was held. */
  capture(input: {
    ref: string;
    amountFils: number;
  }): Promise<{ slip: string }>;
  release(ref: string): Promise<void>;
}

const manual: CardHold = {
  name: "manual",
  // Staff ran it on the terminal: without its code nothing was held.
  async authorise({ approvalCode }) {
    return approvalCode ? { ref: approvalCode } : null;
  },
  async capture({ ref }) {
    return { slip: ref };
  },
  async release() {},
};

/** An amount ending in 51 fils is declined, as the practice terminal does. */
const practice: CardHold = {
  name: "test",
  async authorise({ amountFils }) {
    return amountFils % 100 === 51
      ? null
      : { ref: `HOLD-${randomInt(100_000, 999_999)}` };
  },
  async capture({ ref }) {
    return { slip: ref };
  },
  async release() {},
};

let installed: CardHold | null = null;

export function setCardHold(hold: CardHold | null): void {
  installed = hold;
}

/** The practice one holds money that does not exist: never in production. */
export const testHoldAvailable = (services: Services) =>
  services.config.env !== "production";

export function cardHold(
  services: Services,
  chosen: "manual" | "test",
): CardHold {
  if (installed) return installed;
  return chosen === "test" && testHoldAvailable(services) ? practice : manual;
}
