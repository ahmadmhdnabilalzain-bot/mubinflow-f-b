import { catalogApi, type GroupOption, type ItemType, type PrepArea } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import type { DemoVenue } from './venue.ts'

/** What a guest orders it as, so that an evening looks like one. */
type Course = 'starter' | 'main' | 'dessert' | 'drink' | 'shisha'

interface Dish {
  course: Course
  name: string
  nameAr: string
  description?: string
  descriptionAr?: string
  aed: number
  prepArea: PrepArea
  allergens?: string
  diets?: string
  tags?: string
  kcal?: number
  /** How often it is ordered, compared with others of its course. */
  weight: number
}

const SECTIONS: { name: string; nameAr: string; dishes: Dish[] }[] = [
  {
    name: 'Breakfast',
    nameAr: 'الفطور',
    dishes: [
      {
        course: 'main',
        name: 'Shakshuka',
        nameAr: 'شكشوكة',
        description: 'Three eggs in spiced tomato, with warm bread',
        descriptionAr: 'ثلاث بيضات في صلصة الطماطم المتبّلة مع خبز ساخن',
        aed: 42,
        prepArea: 'kitchen',
        allergens: 'eggs, gluten',
        diets: 'vegetarian',
        tags: 'onion, garlic',
        kcal: 520,
        weight: 3,
      },
      {
        course: 'main',
        name: 'Avocado Toast',
        nameAr: 'توست الأفوكادو',
        description: 'Sourdough, feta and dukkah',
        descriptionAr: 'خبز العجين المخمّر مع الفيتا والدقّة',
        aed: 45,
        prepArea: 'cold',
        allergens: 'gluten, milk, sesame, tree_nuts',
        diets: 'vegetarian',
        kcal: 480,
        weight: 3,
      },
    ],
  },
  {
    name: 'Cold and hot mezze',
    nameAr: 'مقبلات باردة وساخنة',
    dishes: [
      {
        course: 'starter',
        name: 'Hummus',
        nameAr: 'حمّص',
        description: 'Chickpeas, tahini and lemon',
        descriptionAr: 'حمّص مع طحينة وليمون',
        aed: 28,
        prepArea: 'cold',
        allergens: 'sesame, gluten',
        diets: 'vegan, vegetarian',
        tags: 'garlic',
        kcal: 340,
        weight: 9,
      },
      {
        course: 'starter',
        name: 'Fattoush',
        nameAr: 'فتّوش',
        description: 'Crisp salad with sumac and toasted bread',
        descriptionAr: 'سلطة مقرمشة بالسمّاق والخبز المحمّص',
        aed: 32,
        prepArea: 'cold',
        allergens: 'gluten',
        diets: 'vegan, vegetarian',
        tags: 'onion',
        kcal: 260,
        weight: 7,
      },
      {
        course: 'starter',
        name: 'Lentil Soup',
        nameAr: 'شوربة عدس',
        aed: 24,
        prepArea: 'kitchen',
        allergens: 'celery',
        diets: 'vegan, vegetarian',
        tags: 'onion, garlic',
        kcal: 210,
        weight: 5,
      },
      {
        course: 'starter',
        name: 'Fried Halloumi',
        nameAr: 'حلوم مقلي',
        aed: 36,
        prepArea: 'fryer',
        allergens: 'milk',
        diets: 'vegetarian, gluten_free',
        kcal: 410,
        weight: 4,
      },
      {
        course: 'starter',
        name: 'Chicken Wings',
        nameAr: 'أجنحة دجاج',
        description: 'Eight pieces with garlic and lemon',
        descriptionAr: 'ثماني قطع بالثوم والليمون',
        aed: 38,
        prepArea: 'fryer',
        allergens: 'soy, sesame',
        tags: 'garlic',
        kcal: 620,
        weight: 6,
      },
    ],
  },
  {
    name: 'Grill',
    nameAr: 'المشاوي',
    dishes: [
      {
        course: 'main',
        name: 'Mixed Grill',
        nameAr: 'مشاوي مشكّلة',
        description: 'Kofta, lamb cubes and shish taouk with rice',
        descriptionAr: 'كفتة وكباب لحم وشيش طاووق مع الأرز',
        aed: 95,
        prepArea: 'grill',
        allergens: 'milk',
        diets: 'gluten_free',
        tags: 'onion, garlic',
        kcal: 1_050,
        weight: 9,
      },
      {
        course: 'main',
        name: 'Shish Taouk',
        nameAr: 'شيش طاووق',
        aed: 62,
        prepArea: 'grill',
        allergens: 'milk, gluten',
        tags: 'garlic',
        kcal: 690,
        weight: 8,
      },
      {
        course: 'main',
        name: 'Ribeye Steak 300 g',
        nameAr: 'ستيك ريب آي ٣٠٠ غ',
        description: 'With fries and pepper sauce',
        descriptionAr: 'مع البطاطس وصلصة الفلفل',
        aed: 145,
        prepArea: 'grill',
        allergens: 'milk, mustard',
        kcal: 980,
        weight: 4,
      },
      {
        course: 'main',
        name: 'Grilled Sea Bass',
        nameAr: 'سمك قاروص مشوي',
        aed: 98,
        prepArea: 'grill',
        allergens: 'fish',
        diets: 'gluten_free, healthy',
        kcal: 540,
        weight: 4,
      },
    ],
  },
  {
    name: 'Mains',
    nameAr: 'الأطباق الرئيسية',
    dishes: [
      {
        course: 'main',
        name: 'Palm Burger',
        nameAr: 'برجر بالم',
        description: 'Beef, cheddar, pickles and our sauce, with fries',
        descriptionAr: 'لحم بقري وشيدر ومخلّل وصلصتنا الخاصة مع البطاطس',
        aed: 58,
        prepArea: 'grill',
        allergens: 'gluten, milk, eggs, mustard, sesame',
        tags: 'onion, pickles',
        kcal: 970,
        weight: 10,
      },
      {
        course: 'main',
        name: 'Chicken Biryani',
        nameAr: 'برياني دجاج',
        aed: 52,
        prepArea: 'kitchen',
        allergens: 'milk, tree_nuts',
        diets: 'spicy',
        tags: 'onion, coriander',
        kcal: 860,
        weight: 8,
      },
      {
        course: 'main',
        name: 'Margherita Pizza',
        nameAr: 'بيتزا مارغريتا',
        aed: 49,
        prepArea: 'pizza',
        allergens: 'gluten, milk',
        diets: 'vegetarian',
        kcal: 820,
        weight: 7,
      },
      {
        course: 'main',
        name: 'Prawn Linguine',
        nameAr: 'لينغويني بالروبيان',
        aed: 78,
        prepArea: 'kitchen',
        allergens: 'gluten, crustaceans, milk',
        tags: 'garlic, chili',
        kcal: 790,
        weight: 4,
      },
      {
        course: 'main',
        name: 'Mushroom Risotto',
        nameAr: 'ريزوتو الفطر',
        aed: 64,
        prepArea: 'kitchen',
        allergens: 'milk, celery',
        diets: 'vegetarian, gluten_free',
        tags: 'mushroom, onion',
        kcal: 710,
        weight: 3,
      },
    ],
  },
  {
    name: 'Desserts',
    nameAr: 'الحلويات',
    dishes: [
      {
        course: 'dessert',
        name: 'Kunafa',
        nameAr: 'كنافة',
        description: 'Warm, with cheese and orange blossom syrup',
        descriptionAr: 'ساخنة بالجبن وقطر ماء الزهر',
        aed: 36,
        prepArea: 'pastry',
        allergens: 'gluten, milk, tree_nuts',
        diets: 'vegetarian',
        kcal: 640,
        weight: 8,
      },
      {
        course: 'dessert',
        name: 'Umm Ali',
        nameAr: 'أم علي',
        aed: 32,
        prepArea: 'pastry',
        allergens: 'gluten, milk, tree_nuts',
        diets: 'vegetarian',
        kcal: 560,
        weight: 5,
      },
      {
        course: 'dessert',
        name: 'Cheesecake',
        nameAr: 'تشيز كيك',
        aed: 38,
        prepArea: 'pastry',
        allergens: 'gluten, milk, eggs',
        diets: 'vegetarian',
        kcal: 510,
        weight: 4,
      },
    ],
  },
  {
    name: 'Coffee and tea',
    nameAr: 'القهوة والشاي',
    dishes: [
      {
        course: 'drink',
        name: 'Flat White',
        nameAr: 'فلات وايت',
        aed: 21,
        prepArea: 'coffee',
        allergens: 'milk',
        diets: 'vegetarian',
        kcal: 120,
        weight: 8,
      },
      {
        course: 'drink',
        name: 'Spanish Latte',
        nameAr: 'سبانش لاتيه',
        aed: 26,
        prepArea: 'coffee',
        allergens: 'milk',
        diets: 'vegetarian',
        kcal: 240,
        weight: 9,
      },
      {
        course: 'drink',
        name: 'Karak Tea',
        nameAr: 'شاي كرك',
        aed: 12,
        prepArea: 'coffee',
        allergens: 'milk',
        diets: 'vegetarian',
        kcal: 110,
        weight: 7,
      },
      {
        course: 'drink',
        name: 'Arabic Coffee',
        nameAr: 'قهوة عربية',
        aed: 22,
        prepArea: 'coffee',
        diets: 'vegan, vegetarian',
        kcal: 5,
        weight: 3,
      },
    ],
  },
  {
    name: 'Cold drinks',
    nameAr: 'مشروبات باردة',
    dishes: [
      {
        course: 'drink',
        name: 'Lemon and Mint',
        nameAr: 'ليمون ونعناع',
        aed: 24,
        prepArea: 'bar',
        diets: 'vegan, vegetarian',
        kcal: 130,
        weight: 10,
      },
      {
        course: 'drink',
        name: 'Fresh Orange Juice',
        nameAr: 'عصير برتقال طازج',
        aed: 25,
        prepArea: 'bar',
        diets: 'vegan, vegetarian',
        kcal: 160,
        weight: 6,
      },
      {
        course: 'drink',
        name: 'Still Water 750 ml',
        nameAr: 'مياه ٧٥٠ مل',
        aed: 16,
        prepArea: 'none',
        diets: 'vegan, vegetarian',
        kcal: 0,
        weight: 12,
      },
    ],
  },
  {
    name: 'Shisha',
    nameAr: 'الشيشة',
    dishes: [
      {
        course: 'shisha',
        name: 'Double Apple Shisha',
        nameAr: 'شيشة تفاحتين',
        aed: 75,
        prepArea: 'shisha',
        weight: 6,
      },
      {
        course: 'shisha',
        name: 'Grape and Mint Shisha',
        nameAr: 'شيشة عنب ونعناع',
        aed: 75,
        prepArea: 'shisha',
        weight: 4,
      },
    ],
  },
]

const typeOf = (course: Course): ItemType =>
  course === 'drink' ? 'drink' : course === 'shisha' ? 'shisha' : 'food'

export interface DemoDish {
  id: string
  course: Course
  name: string
  weight: number
  /** For each question the guest has to answer: the options, the usual one first. */
  questions: string[][]
}

/** Brings the menu in the way a new customer would: from a spreadsheet. */
export async function writeMenu(venue: DemoVenue): Promise<DemoDish[]> {
  const { owner, brandId } = venue
  const menu = await owner.call(catalogApi.createMenu, {
    body: {
      brandId,
      name: 'All day menu',
      nameAr: 'قائمة طوال اليوم',
      channels: [],
      branchIds: null,
      schedule: null,
    },
  })
  const result = await owner.call(catalogApi.importItems, {
    body: {
      brandId,
      menuId: menu.id,
      apply: true,
      rows: SECTIONS.flatMap((section) =>
        section.dishes.map((dish) => ({
          section: section.name,
          sectionAr: section.nameAr,
          name: dish.name,
          nameAr: dish.nameAr,
          description: dish.description ?? '',
          descriptionAr: dish.descriptionAr ?? '',
          price: String(dish.aed),
          type: typeOf(dish.course),
          prepArea: dish.prepArea,
          allergens: dish.allergens ?? '',
          allergensConfirmed: 'yes',
          diets: dish.diets ?? '',
          tags: dish.tags ?? '',
          calories: dish.kcal === undefined ? '' : String(dish.kcal),
          ...(dish.course === 'shisha' ? { minAge: '18' } : {}),
        })),
      ),
    },
  })
  const wrong = result.rows.flatMap((row) => row.problems.map((p) => `${row.name}: ${p.field} ${p.code}`))
  if (!result.applied || wrong.length) throw new Error(`The demo menu was not accepted: ${wrong.join('; ')}`)

  const items = await owner.call(catalogApi.listItems)
  const idOf = new Map(items.map((i) => [i.name, i.id]))
  const questions = await addChoices(venue, idOf)
  const dishes = SECTIONS.flatMap((s) => s.dishes).map(({ course, name, weight }) => ({
    id: idOf.get(name) ?? '',
    course,
    name,
    weight,
    questions: questions.get(name) ?? [],
  }))
  await owner.call(catalogApi.publishMenu, { params: { id: menu.id } })
  // A dish to share says how much comes.
  const grill = await owner.call(catalogApi.getItem, { params: { id: idOf.get('Mixed Grill') ?? '' } })
  await owner.call(catalogApi.updateItem, {
    params: { id: grill.id },
    body: { ...grill, portionGrams: 750, pieces: 6, serves: 2 },
  })
  // A coupon to hand to a new neighbour. It changes nothing until somebody types it.
  await owner.call(catalogApi.savePromotion, {
    params: { id: newId() },
    body: {
      name: 'Welcome, neighbour',
      nameAr: 'أهلًا بالجيران',
      kind: 'coupon',
      buyItemIds: [],
      buyQty: 1,
      getItemIds: [],
      getQty: 1,
      percentOff: 1_000,
      amountOff: null,
      code: 'WELCOME10',
      maxPerOrder: 1,
      maxPerDay: 20,
      maxTotal: null,
      stackable: false,
      priority: 0,
      branchIds: null,
      channels: [],
      schedule: null,
    },
  })
  return dishes
}

async function addChoices({ owner }: DemoVenue, idOf: Map<string, string>): Promise<Map<string, string[][]>> {
  const questions = new Map<string, string[][]>()
  const option = (name: string, nameAr: string, aed = 0, more: Partial<GroupOption> = {}): GroupOption => ({
    id: newId(),
    name,
    nameAr,
    priceFils: aed * 100,
    isDefault: false,
    maxQty: 1,
    addsAllergens: [],
    removesAllergens: [],
    removesTag: null,
    calories: null,
    ...more,
  })
  const groups = [
    {
      on: ['Ribeye Steak 300 g', 'Palm Burger'],
      kind: 'choice' as const,
      name: 'How would you like it cooked?',
      nameAr: 'كيف تفضّل درجة الطهي؟',
      min: 1,
      max: 1,
      options: [
        option('Medium rare', 'نصف استواء'),
        option('Medium', 'استواء متوسط'),
        option('Well done', 'مطهو جيداً'),
      ],
    },
    {
      on: ['Mixed Grill'],
      kind: 'choice' as const,
      name: 'How spicy?',
      nameAr: 'ما درجة الحدّة؟',
      min: 1,
      max: 1,
      spice: true,
      options: [
        option('Mild', 'خفيف', 0, { isDefault: true }),
        option('Medium spicy', 'متوسط الحدّة'),
        option('Hot', 'حار'),
      ],
    },
    {
      on: ['Flat White', 'Spanish Latte'],
      kind: 'choice' as const,
      name: 'Milk',
      nameAr: 'الحليب',
      min: 1,
      max: 1,
      options: [
        option('Full fat', 'كامل الدسم', 0, { isDefault: true }),
        option('Oat', 'حليب الشوفان', 5, {
          addsAllergens: ['gluten'],
          removesAllergens: ['milk'],
          calories: -30,
        }),
        option('Almond', 'حليب اللوز', 5, {
          addsAllergens: ['tree_nuts'],
          removesAllergens: ['milk'],
          calories: -70,
        }),
      ],
    },
    {
      on: ['Palm Burger'],
      kind: 'extra' as const,
      name: 'Add to your burger',
      nameAr: 'أضف إلى برجرك',
      min: 0,
      max: 3,
      options: [
        option('Extra patty', 'قطعة لحم إضافية', 18, { maxQty: 2, calories: 250 }),
        option('Cheddar', 'شيدر', 6, { addsAllergens: ['milk'], calories: 110 }),
        option('Avocado', 'أفوكادو', 10, { calories: 80 }),
      ],
    },
    {
      on: ['Palm Burger', 'Mixed Grill'],
      kind: 'remove' as const,
      name: 'Leave out',
      nameAr: 'بدون',
      min: 0,
      max: 1,
      options: [option('No onion', 'بدون بصل', 0, { removesTag: 'onion', calories: -15 })],
    },
  ]
  for (const { on, ...group } of groups) {
    const id = newId()
    await owner.call(catalogApi.saveGroup, { params: { id }, body: group })
    for (const name of on) {
      if (group.min > 0) {
        questions.set(name, [...(questions.get(name) ?? []), group.options.map((o) => o.id)])
      }
      const itemId = idOf.get(name) ?? ''
      const item = await owner.call(catalogApi.getItem, { params: { id: itemId } })
      await owner.call(catalogApi.updateItem, {
        params: { id: itemId },
        body: { ...item, groupIds: [...item.groupIds, id], comboSteps: [] },
      })
    }
  }
  return questions
}
