import type { Allergen, SampleDish, VenueType } from '@mubinflow/contracts'

/**
 * A starting menu for each kind of venue: common dishes with everyday UAE prices, to be changed or thrown away. The
 * allergens are what such a dish usually holds; nothing goes in front of guests until the owner has confirmed them.
 */

type Dish = [name: string, nameAr: string, aed: number, allergens?: Allergen[], alcohol?: boolean]
type Section = [name: string, nameAr: string, type: 'food' | 'drink' | 'alcohol' | 'shisha', dishes: Dish[]]

const STARTERS: Section = [
  'Starters',
  'المقبلات',
  'food',
  [
    ['Hummus', 'حمص', 22, ['sesame']],
    ['Fattoush', 'فتوش', 28, ['gluten']],
    ['Lentil soup', 'شوربة عدس', 20],
  ],
]
const MAINS: Section = [
  'Mains',
  'الأطباق الرئيسية',
  'food',
  [
    ['Chicken shish tawook', 'شيش طاووق', 52, ['milk']],
    ['Mixed grill', 'مشاوي مشكلة', 95],
    ['Grilled hammour', 'سمك هامور مشوي', 88, ['fish']],
    ['Chicken biryani', 'برياني دجاج', 45, ['milk', 'tree_nuts']],
  ],
]
const SWEETS: Section = [
  'Desserts',
  'الحلويات',
  'food',
  [
    ['Umm Ali', 'أم علي', 30, ['gluten', 'milk', 'tree_nuts']],
    ['Kunafa', 'كنافة', 32, ['gluten', 'milk', 'tree_nuts']],
  ],
]
const SOFT: Section = [
  'Drinks',
  'المشروبات',
  'drink',
  [
    ['Water', 'ماء', 8],
    ['Soft drink', 'مشروب غازي', 12],
    ['Fresh lemon mint', 'ليمون بالنعناع', 22],
    ['Karak tea', 'شاي كرك', 8, ['milk']],
  ],
]
const COFFEE: Section = [
  'Coffee',
  'القهوة',
  'drink',
  [
    ['Espresso', 'إسبريسو', 14],
    ['Flat white', 'فلات وايت', 22, ['milk']],
    ['Spanish latte', 'سبانش لاتيه', 26, ['milk']],
    ['Iced Americano', 'أمريكانو مثلج', 20],
  ],
]
const BAKES: Section = [
  'From the oven',
  'من الفرن',
  'food',
  [
    ['Butter croissant', 'كرواسون بالزبدة', 14, ['gluten', 'milk', 'eggs']],
    ['Zaatar manakish', 'مناقيش زعتر', 16, ['gluten', 'sesame']],
    ['Cheese manakish', 'مناقيش جبنة', 20, ['gluten', 'milk', 'sesame']],
    ['Date cake', 'كيكة التمر', 24, ['gluten', 'milk', 'eggs']],
  ],
]
const BAR_BITES: Section = [
  'Bites',
  'مقبلات خفيفة',
  'food',
  [
    ['Fries', 'بطاطس مقلية', 28],
    ['Chicken wings', 'أجنحة دجاج', 45],
    ['Sliders', 'برغر صغير', 55, ['gluten', 'milk', 'sesame']],
  ],
]
const ALCOHOL: Section = [
  'Bar',
  'البار',
  'alcohol',
  [
    ['House lager, pint', 'جعة، كأس كبير', 45, ['gluten'], true],
    ['House wine, glass', 'نبيذ، كأس', 48, ['sulphites'], true],
    ['Gin and tonic', 'جن وتونيك', 55, [], true],
  ],
]
const MOCKTAILS: Section = [
  'Mocktails',
  'مشروبات مبتكرة',
  'drink',
  [
    ['Virgin mojito', 'موهيتو بدون كحول', 35],
    ['Passion cooler', 'كولر الباشن فروت', 35],
  ],
]
const SHISHA: Section = [
  'Shisha',
  'الشيشة',
  'shisha',
  [
    ['Double apple', 'تفاحتين', 65],
    ['Grape and mint', 'عنب ونعناع', 65],
    ['Extra coal', 'فحم إضافي', 10],
  ],
]
const FAST: Section = [
  'Burgers and wraps',
  'برغر وساندويتشات',
  'food',
  [
    ['Beef burger', 'برغر لحم', 38, ['gluten', 'milk', 'sesame', 'eggs']],
    ['Chicken shawarma wrap', 'شاورما دجاج', 22, ['gluten', 'sesame']],
    ['Falafel wrap', 'ساندويتش فلافل', 18, ['gluten', 'sesame']],
    ['Loaded fries', 'بطاطس بالإضافات', 30, ['milk']],
  ],
]
const PLATTERS: Section = [
  'Per guest',
  'للضيف الواحد',
  'food',
  [
    ['Breakfast buffet', 'بوفيه فطور', 75, ['gluten', 'milk', 'eggs']],
    ['Lunch buffet', 'بوفيه غداء', 110, ['gluten', 'milk', 'sesame']],
    ['Canapés, 6 pieces', 'مقبلات صغيرة، 6 قطع', 60, ['gluten', 'milk']],
  ],
]

const MILK = 'Milk: Full fat milk, Low fat milk, Oat milk 5, Almond milk 5'

/** The questions a guest is asked about a coffee, from the first day. */
const QUESTIONS: Record<string, { sizes?: string; choice?: string }> = {
  'Flat white': { sizes: 'Regular 22, Large 26', choice: MILK },
  'Spanish latte': { sizes: 'Regular 26, Large 30', choice: MILK },
  'Iced Americano': { sizes: 'Regular 20, Large 24' },
}

const MENUS: Record<VenueType, Section[]> = {
  restaurant: [STARTERS, MAINS, SWEETS, SOFT, COFFEE],
  cafe: [COFFEE, BAKES, SOFT],
  bakery: [BAKES, COFFEE, SOFT],
  bar: [BAR_BITES, ALCOHOL, MOCKTAILS, SOFT],
  lounge: [BAR_BITES, MOCKTAILS, SOFT, SHISHA, ALCOHOL],
  nightclub: [BAR_BITES, ALCOHOL, MOCKTAILS, SOFT],
  shisha: [SHISHA, MOCKTAILS, SOFT, BAR_BITES],
  cloud_kitchen: [FAST, SOFT],
  food_truck: [FAST, SOFT],
  catering: [PLATTERS, SOFT],
  hotel_outlet: [STARTERS, MAINS, SWEETS, SOFT, COFFEE, ALCOHOL],
  beach_club: [BAR_BITES, FAST, MOCKTAILS, SOFT, ALCOHOL],
  canteen: [MAINS, BAKES, SOFT],
  // Nothing is sold from a store room.
  store: [],
}

/** The dishes for a venue, without what its licences do not allow. */
export function sampleDishes(venue: {
  venueTypes: readonly VenueType[]
  alcoholLicensed: boolean
  shishaLicensed: boolean
}): {
  type: VenueType
  dishes: (SampleDish & { type: Section[2]; sizes?: string; choice?: string })[]
} {
  const type = venue.venueTypes[0] ?? 'restaurant'
  const dishes = MENUS[type]
    .filter(([, , kind]) => kind !== 'alcohol' || venue.alcoholLicensed)
    .filter(([, , kind]) => kind !== 'shisha' || venue.shishaLicensed)
    .flatMap(([section, sectionAr, kind, list]) =>
      list.map(([name, nameAr, aed, allergens = [], containsAlcohol = false]) => ({
        section,
        sectionAr,
        name,
        nameAr,
        priceFils: aed * 100,
        allergens,
        containsAlcohol,
        type: kind,
        ...QUESTIONS[name],
      })),
    )
  return { type, dishes }
}
