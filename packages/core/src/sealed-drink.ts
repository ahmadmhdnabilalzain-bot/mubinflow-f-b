/** Why it matters, with the law and its start date: HOUSE_DRINK_EXCISE in uae-rules. */
const SEALED_DRINK =
  /\b(bottled|canned|bottle of|cold[ -]?brew|iced tea|kombucha)\b|معبأ|معبّأ|معلب|معلّب|كولد ?برو|شاي مثلج|قارورة|زجاجة/i

/**
 * Whether a drink's name suggests it may be sold sealed. The menu does not say how a drink is handed over, so this
 * only prompts the owner to look: water is never sweetened, and alcohol is not excise goods.
 */
export function mayBeSealedDrink(item: { type: string; name: string; nameAr?: string | null }): boolean {
  if (item.type !== 'drink' || /water|ماء|مياه/i.test(`${item.name} ${item.nameAr ?? ''}`)) return false
  return SEALED_DRINK.test(`${item.name} ${item.nameAr ?? ''}`)
}
