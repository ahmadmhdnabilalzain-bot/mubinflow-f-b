/** Which branches a changed rule concerns. */
export const concerns = (
  rule: { emirates: readonly string[]; venueTypes: readonly string[] },
  branch: { emirate: string; venueTypes: readonly string[] },
) =>
  (rule.emirates.length === 0 || rule.emirates.includes(branch.emirate)) &&
  (rule.venueTypes.length === 0 || rule.venueTypes.some((type) => branch.venueTypes.includes(type)))
