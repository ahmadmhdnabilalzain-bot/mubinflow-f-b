import { ALLERGENS, CHANNELS, DIETS, ITEM_TYPES, PREP_AREAS } from '@mubinflow/contracts'
import { useT } from '@/shared/i18n'

/** Words people often want left out. Others can be typed. */
export const COMMON_TAGS = [
  'onion',
  'garlic',
  'tomato',
  'coriander',
  'pickles',
  'chili',
  'mayonnaise',
  'mushroom',
  'cheese',
  'olives',
  'sugar',
  'ice',
] as const

/** The choice lists of the menu, in the person's language. */
export function useMenuOptions() {
  const t = useT('catalog')
  const list = (prefix: string, values: readonly string[]) =>
    values.map((value) => ({ value, label: t(`${prefix}.${value}`) }))
  return {
    allergens: list('allergen', ALLERGENS),
    diets: list('diet', DIETS),
    types: list('type', ITEM_TYPES),
    prepAreas: list('prep', PREP_AREAS),
    channels: list('channel', CHANNELS),
    soldBy: list('soldBy', ['portion', 'weight', 'open']),
  }
}

/** A tag in words when it is a common one, otherwise as typed. */
export function useTagLabel() {
  const t = useT('catalog')
  return (tag: string) =>
    (COMMON_TAGS as readonly string[]).includes(tag) ? t(`tag.${tag}`) : tag.replaceAll('_', ' ')
}
