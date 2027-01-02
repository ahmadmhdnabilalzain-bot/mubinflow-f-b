/** A weighing scale at the counter. Read through the device bridge; without one, staff type the weight. */
export interface Scale {
  /** Grams on the scale now, or null when it does not answer. */
  read(branchId: string): Promise<number | null>
}

/** Stands in for a scale while trying the screens. */
export const testScale: Scale = { read: async () => 250 }

let real: Scale | null = null
/** Where a real scale plugs in. */
export const setScale = (scale: Scale | null) => {
  real = scale
}

export const scaleFor = (kind: 'none' | 'test', testAllowed: boolean): Scale | null =>
  real ?? (kind === 'test' && testAllowed ? testScale : null)
