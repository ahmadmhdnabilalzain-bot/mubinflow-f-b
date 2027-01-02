/**
 * Shares what the books charge beyond ingredients, such as wages and rent, over the dishes by what each sold, so that
 * the net profit of all dishes is exactly the profit of the books.
 */
export function shareOverhead(
  dishes: readonly { netFils: number; costFils: number }[],
  profitFils: number,
): number[] {
  const sales = dishes.reduce((s, d) => s + d.netFils, 0)
  const overhead = sales - dishes.reduce((s, d) => s + d.costFils, 0) - profitFils
  if (sales <= 0) return dishes.map(() => 0)
  // Running totals, so that rounding never loses or invents a fils.
  let soFar = 0
  let given = 0
  return dishes.map((d) => {
    soFar += d.netFils
    const upTo = Math.round((overhead * soFar) / sales)
    const share = upTo - given
    given = upTo
    return share
  })
}
