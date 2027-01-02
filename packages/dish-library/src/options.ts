import type { Allergen, OptionGroupKind } from '@mubinflow/contracts'
import { ingredientOf } from './ingredients.ts'
import type { LibraryDish, RecipeEntry } from './types.ts'

/**
 * The sizes, choices, extras and things to leave out that venues usually offer with a dish. Suggestions only: a venue
 * sets its own prices and changes anything afterwards. Dishes with the same key share one group in a venue's menu.
 */
export interface LibraryOption {
  key: string
  name: string
  nameAr: string
  /** Suggested addition to the price. */
  priceFils: number
  isDefault: boolean
  /** How much of the dish's recipe this size uses. 10000 is the recipe as written. */
  scaleBp: number
  /** What it puts in, and what it takes out of the dish's recipe. */
  adds: readonly RecipeEntry[]
  removes: readonly string[]
  /** The word guests can avoid that this option takes away. */
  removesTag: string | null
  /** Only filled when it is certain for every dish that offers the group. */
  removesAllergens: readonly Allergen[]
}

export interface LibraryGroup {
  key: string
  kind: OptionGroupKind
  name: string
  nameAr: string
  /** For extras: how many may be taken. */
  max: number
  options: readonly LibraryOption[]
}

const option = (
  key: string,
  name: string,
  nameAr: string,
  more: Partial<LibraryOption> = {},
): LibraryOption => ({
  key,
  name,
  nameAr,
  priceFils: 0,
  isDefault: false,
  scaleBp: 10_000,
  adds: [],
  removes: [],
  removesTag: null,
  removesAllergens: [],
  ...more,
})

const add = (ingredient: string, qty: number) => [{ ingredient, qty }]

const size = (key: string, sizes: readonly [string, string, string, number, number][]): LibraryGroup => ({
  key,
  kind: 'size',
  name: 'Size',
  nameAr: 'الحجم',
  max: 1,
  options: sizes.map(([id, name, nameAr, priceFils, scaleBp], i) =>
    option(id, name, nameAr, { priceFils, scaleBp, isDefault: i === 0 }),
  ),
})

const choice = (key: string, name: string, nameAr: string, options: LibraryOption[]): LibraryGroup => ({
  key,
  kind: 'choice',
  name,
  nameAr,
  max: 1,
  options,
})

const extras = (key: string, options: LibraryOption[]): LibraryGroup => ({
  key,
  kind: 'extra',
  name: 'Extras',
  nameAr: 'إضافات',
  max: options.length,
  options,
})

const extra = (
  key: string,
  name: string,
  nameAr: string,
  priceFils: number,
  ingredient: string,
  qty: number,
) => option(key, name, nameAr, { priceFils, adds: add(ingredient, qty) })

const COFFEE_SIZE = size('size-coffee', [
  ['regular', 'Regular', 'عادي', 0, 10_000],
  ['large', 'Large', 'كبير', 400, 13_500],
])
const TEA_SIZE = size('size-tea', [
  ['regular', 'Regular', 'عادي', 0, 10_000],
  ['large', 'Large', 'كبير', 300, 14_000],
])
const JUICE_SIZE = size('size-juice', [
  ['regular', 'Regular', 'عادي', 0, 10_000],
  ['large', 'Large', 'كبير', 600, 14_000],
])
const PIZZA_SIZE = size('size-pizza', [
  ['regular', 'Regular', 'وسط', 0, 10_000],
  ['large', 'Large', 'كبير', 1_500, 14_000],
  ['family', 'Family', 'عائلي', 3_000, 19_000],
])

const SPIRIT_SIZE = size('size-spirit', [
  ['single', 'Single', 'مفرد', 0, 10_000],
  ['double', 'Double', 'دبل', 2_500, 20_000],
])

const milk = (key: string, onlyMilk: boolean): LibraryGroup => {
  const instead = (id: string, name: string, nameAr: string) =>
    option(id, name, nameAr, {
      priceFils: 400,
      adds: add(id, 200),
      removes: ['milk'],
      removesAllergens: onlyMilk ? ['milk'] : [],
    })
  return choice(key, 'Milk', 'الحليب', [
    option('full_fat', 'Full fat', 'كامل الدسم', { isDefault: true }),
    instead('oat_milk', 'Oat milk', 'حليب الشوفان'),
    instead('almond_milk', 'Almond milk', 'حليب اللوز'),
  ])
}

const SHOT = extra('shot', 'Extra shot', 'جرعة إضافية', 500, 'coffee_beans', 9)
const COFFEE_EXTRAS = extras('extras-coffee', [
  SHOT,
  extra('vanilla', 'Vanilla syrup', 'شراب الفانيليا', 300, 'vanilla_syrup', 15),
  extra('caramel', 'Caramel syrup', 'شراب الكراميل', 300, 'caramel_syrup', 15),
])
const BLACK_COFFEE_EXTRAS = extras('extras-black-coffee', [SHOT])

const SUGAR = choice('sugar', 'Sugar', 'السكر', [
  option('normal', 'Normal sugar', 'سكر عادي', { isDefault: true }),
  option('less', 'Less sugar', 'سكر أقل'),
  option('none', 'No sugar', 'بدون سكر', { removes: ['sugar'], removesTag: 'sugar' }),
])

const PIZZA_EXTRAS = extras('extras-pizza', [
  extra('cheese', 'Extra cheese', 'جبنة إضافية', 700, 'mozzarella', 40),
  extra('mushroom', 'Mushrooms', 'فطر', 500, 'mushroom', 30),
  extra('olives', 'Olives', 'زيتون', 400, 'olives', 20),
  extra('pepperoni', 'Beef pepperoni', 'بيبروني بقري', 900, 'beef_pepperoni', 30),
])
const BURGER_EXTRAS = extras('extras-burger', [
  extra('cheese', 'Extra cheese', 'جبنة إضافية', 500, 'cheddar', 25),
  extra('patty', 'Extra beef patty', 'قطعة لحم إضافية', 1_500, 'beef_mince', 150),
  extra('bacon', 'Beef bacon', 'بيكون بقري', 700, 'beef_bacon', 25),
  extra('egg', 'Fried egg', 'بيضة مقلية', 300, 'egg', 1),
  extra('jalapeno', 'Jalapeños', 'هالبينو', 300, 'jalapeno', 15),
])
const SANDWICH_EXTRAS = extras('extras-sandwich', [
  extra('cheese', 'Extra cheese', 'جبنة إضافية', 500, 'cheddar', 25),
  extra('garlic', 'Garlic sauce', 'ثومية', 300, 'garlic_sauce', 25),
  extra('jalapeno', 'Jalapeños', 'هالبينو', 300, 'jalapeno', 15),
])
const SALAD_EXTRAS = extras('extras-salad', [
  extra('chicken', 'Grilled chicken', 'دجاج مشوي', 1_200, 'chicken_breast', 100),
  extra('halloumi', 'Halloumi', 'حلوم', 1_200, 'halloumi', 60),
  extra('prawns', 'Prawns', 'روبيان', 1_800, 'prawns', 80),
])

const SPICE = choice('spice', 'Spice level', 'درجة الحدّة', [
  option('mild', 'Mild', 'خفيف'),
  option('medium', 'Medium', 'وسط', { isDefault: true }),
  option('hot', 'Hot', 'حار'),
])
const DONENESS = choice('doneness', 'How cooked', 'درجة الاستواء', [
  option('medium_rare', 'Medium rare', 'نصف استواء مائل للنيء'),
  option('medium', 'Medium', 'نصف استواء', { isDefault: true }),
  option('medium_well', 'Medium well', 'شبه مستوٍ'),
  option('well_done', 'Well done', 'مستوٍ تمامًا'),
])

const SHISHA_HEAD = choice('shisha-head', 'Head', 'رأس الشيشة', [
  option('clay', 'Clay head', 'رأس فخار', { isDefault: true }),
  option('fruit', 'Fruit head', 'رأس فواكه', { priceFils: 1_500, adds: add('orange', 150) }),
])
const SHISHA_EXTRAS = extras('extras-shisha', [
  option('ice', 'Ice in the base', 'ثلج في القاعدة', { priceFils: 500, adds: add('ice', 200) }),
  extra('coals', 'Extra coals', 'فحم إضافي', 500, 'coal', 3),
])

/** What people ask to leave out, by the word for it, and the ingredients that word covers. */
const LEAVE_OUT: readonly { tag: string; name: string; nameAr: string; of: readonly string[] }[] = [
  { tag: 'onion', name: 'No onion', nameAr: 'بدون بصل', of: ['onion', 'red_onion', 'spring_onion'] },
  { tag: 'tomato', name: 'No tomato', nameAr: 'بدون طماطم', of: ['tomato', 'cherry_tomato'] },
  { tag: 'lettuce', name: 'No lettuce', nameAr: 'بدون خس', of: ['lettuce'] },
  { tag: 'pickles', name: 'No pickles', nameAr: 'بدون مخلل', of: ['pickles'] },
  { tag: 'mayonnaise', name: 'No mayonnaise', nameAr: 'بدون مايونيز', of: ['mayonnaise'] },
  { tag: 'mushroom', name: 'No mushrooms', nameAr: 'بدون فطر', of: ['mushroom'] },
  { tag: 'olives', name: 'No olives', nameAr: 'بدون زيتون', of: ['olives'] },
  {
    tag: 'chilli',
    name: 'No chilli',
    nameAr: 'بدون فلفل حار',
    of: ['jalapeno', 'green_chilli', 'red_chilli'],
  },
  { tag: 'coriander', name: 'No coriander', nameAr: 'بدون كزبرة', of: ['coriander'] },
  { tag: 'ice', name: 'No ice', nameAr: 'بدون ثلج', of: ['ice'] },
  { tag: 'sugar', name: 'No sugar', nameAr: 'بدون سكر', of: ['sugar', 'sugar_syrup'] },
]

function leaveOut(uses: ReadonlySet<string>): LibraryGroup[] {
  const found = LEAVE_OUT.filter((l) => l.of.some((i) => uses.has(i)))
  if (found.length === 0) return []
  return [
    {
      key: `without-${found.map((f) => f.tag).join('-')}`,
      kind: 'remove',
      name: 'Leave out',
      nameAr: 'بدون',
      max: found.length,
      options: found.map((f) => option(f.tag, f.name, f.nameAr, { removes: f.of, removesTag: f.tag })),
    },
  ]
}

/** Milk is certain to be gone with another milk only when nothing else in the dish holds it. */
const onlyMilk = (dish: LibraryDish) =>
  dish.recipe.every((l) => l.ingredient === 'milk' || !ingredientOf(l.ingredient).allergens.includes('milk'))

/** The groups usual for a dish, in the order a guest is asked. */
export function groupsOf(dish: LibraryDish): LibraryGroup[] {
  const uses = new Set(dish.recipe.map((l) => l.ingredient))
  const has = (pattern: RegExp) => pattern.test(dish.key)
  const drink = dish.course === 'hot_drink' || dish.course === 'cold_drink'

  if (dish.course === 'shisha') return [SHISHA_HEAD, SHISHA_EXTRAS]
  if (has(/-measure$/)) return [SPIRIT_SIZE]
  if (drink && uses.has('coffee_beans')) {
    if (has(/^(espresso|double-espresso|cortado)$/)) return [BLACK_COFFEE_EXTRAS]
    if (!uses.has('milk')) return [COFFEE_SIZE, BLACK_COFFEE_EXTRAS]
    const sure = onlyMilk(dish)
    return [COFFEE_SIZE, milk(sure ? 'milk' : 'milk-mixed', sure), COFFEE_EXTRAS]
  }
  if (drink && (uses.has('black_tea') || uses.has('green_tea'))) {
    if (dish.course === 'hot_drink') return [TEA_SIZE, ...(uses.has('sugar') ? [SUGAR] : [])]
    return [JUICE_SIZE, ...leaveOut(uses)]
  }
  if (dish.course === 'juice') return [JUICE_SIZE, ...leaveOut(uses)]
  if (dish.course === 'mocktail') return leaveOut(uses)

  if (has(/pizza$/) || has(/^margherita$/)) return [PIZZA_SIZE, PIZZA_EXTRAS, ...leaveOut(uses)]
  if (has(/burger/)) return [BURGER_EXTRAS, ...leaveOut(uses)]
  if (has(/sandwich|wrap|toastie|hot-dog|doner|paratha-roll|hawawshi|tacos/)) {
    return [SANDWICH_EXTRAS, ...leaveOut(uses)]
  }
  if (dish.course === 'salad') return [SALAD_EXTRAS, ...leaveOut(uses)]
  if (has(/steak$|^sirloin/)) return [DONENESS]
  if (dish.claims.includes('spicy') && (dish.course === 'main' || dish.course === 'starter')) return [SPICE]
  return []
}
