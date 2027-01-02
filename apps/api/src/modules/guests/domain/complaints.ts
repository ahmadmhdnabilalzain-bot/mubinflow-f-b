/** Three stars or fewer from a guest of ours is a complaint. A public review is answered where it stands. */
export const isComplaint = (rating: number, isPublic: boolean): boolean => !isPublic && rating <= 3

export const dueBy = (at: Date, hours: number): Date => new Date(at.getTime() + hours * 3_600_000)

export const isOverdue = (dueAt: string | null, handledAt: string | null, now: Date): boolean =>
  handledAt === null && dueAt !== null && Date.parse(dueAt) < now.getTime()

/** What putting it right cost: the credit given and anything else written down, each once. */
export const costOf = (offerFils: number | null, otherFils: number | null): number =>
  (offerFils ?? 0) + (otherFils ?? 0)
