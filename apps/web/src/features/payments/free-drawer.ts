/**
 * The drawer to offer when a shift is opened: the one this till used last, unless somebody else has it open. Then the
 * next one that is free, or nothing, so that a name is typed.
 */
export function freeDrawer(
  drawers: readonly { drawer: string; openBy: string | null }[],
  lastUsed: string | null,
  first: string,
): string {
  const taken = new Set(drawers.filter((d) => d.openBy !== null).map((d) => d.drawer))
  const wanted = [lastUsed, ...drawers.map((d) => d.drawer), first]
  return wanted.find((name) => name && !taken.has(name)) ?? ''
}
