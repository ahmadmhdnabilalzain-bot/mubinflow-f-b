/** The people a message is for: those of its branch (or every branch) and its job (or every job). */
export function audienceOf<P extends { branchIds: readonly string[]; job: string }>(
  message: { branchId: string | null; job: string | null },
  staff: readonly P[],
): P[] {
  return staff.filter(
    (s) =>
      (message.branchId === null || s.branchIds.includes(message.branchId)) &&
      (message.job === null || s.job === message.job),
  )
}
