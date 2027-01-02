export const TIP_PERCENTS = [10, 15, 20]

/** A share of the bill to the nearest quarter dirham, so that it can also be handed over in coins. */
export const tipOf = (billFils: number, percent: number) => Math.round((billFils * percent) / 100 / 25) * 25
