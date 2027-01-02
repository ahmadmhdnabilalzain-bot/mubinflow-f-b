/** What a handover says, with nothing written left out. A quiet shift has nothing to say, and may say so. */
export interface HandoverParts {
  broke?: string | null | undefined
  ranOut?: string | null | undefined
  unhappy?: string | null | undefined
  other?: string | null | undefined
}

const written = (text: string | null | undefined) => text?.trim() || null

export const handoverParts = (input: HandoverParts) => ({
  broke: written(input.broke),
  ranOut: written(input.ranOut),
  unhappy: written(input.unhappy),
  other: written(input.other),
})
