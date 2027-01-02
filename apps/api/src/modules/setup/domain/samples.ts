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
    ['Mixed grill', 'مشاوي مشكلة', 55],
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
    ['House mix', 'خلطة المحل', 75],
    ['New head, same flavour', 'رأس جديد بنفس النكهة', 35],
    ['New head, new flavour', 'رأس جديد بنكهة أخرى', 45],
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

/**
 * Written the way such venues write (docs/research/07-uae-menus.md): short, what is in it, no praise. A native
 * speaker should read the Arabic. Water and soft drinks need no words.
 */
const DESCRIPTIONS: Record<string, [en: string, ar: string]> = {
  Hummus: ['Chickpeas, tahini, lemon, olive oil.', 'حمص مع طحينة وليمون وزيت زيتون.'],
  Fattoush: ['Garden greens, sumac, crisp bread.', 'خضار طازجة مع سماق وخبز مقرمش.'],
  'Lentil soup': ['Red lentils with cumin and lemon.', 'عدس أحمر مع الكمون والليمون.'],
  'Chicken shish tawook': [
    'Marinated chicken from the charcoal, garlic sauce.',
    'دجاج متبّل على الفحم مع ثومية.',
  ],
  'Mixed grill': [
    'Kofta, tawook and lamb from the charcoal, bread.',
    'كفتة وطاووق ولحم غنم على الفحم مع الخبز.',
  ],
  'Grilled hammour': ['Whole fillet, dried lime, rice.', 'فيليه هامور مع لومي وعيش.'],
  'Chicken biryani': ['Spiced rice and chicken, yoghurt.', 'عيش بالبزار مع الدجاج ويتقدم مع روب.'],
  'Umm Ali': ['Warm pastry pudding with milk and nuts.', 'أم علي دافئة بالحليب والمكسرات.'],
  Kunafa: ['Cheese, crisp pastry, syrup.', 'جبن وعجينة مقرمشة مع الشيرة.'],
  'Fresh lemon mint': ['Lemon and mint, blended with ice.', 'ليمون ونعناع مخفوق مع الثلج.'],
  'Karak tea': ['Strong tea with milk and cardamom.', 'شاي ثقيل بالحليب والهيل.'],
  Espresso: ['One shot.', 'شوت واحد.'],
  'Flat white': ['Double espresso, steamed milk.', 'دبل إسبريسو مع حليب مبخّر.'],
  'Spanish latte': ['Espresso, milk, condensed milk.', 'إسبريسو وحليب وحليب مكثّف.'],
  'Iced Americano': ['Espresso over water and ice.', 'إسبريسو مع ماء وثلج.'],
  'Butter croissant': ['Baked this morning, all butter.', 'كرواسون بالزبدة، خُبز هذا الصباح.'],
  'Zaatar manakish': ['Flatbread with zaatar and olive oil.', 'مناقيش بالزعتر وزيت الزيتون.'],
  'Cheese manakish': ['Flatbread with white cheese.', 'مناقيش بالجبنة البيضاء.'],
  'Date cake': ['Soft date sponge with a little caramel.', 'كيكة تمر طرية مع قليل من الكراميل.'],
  Fries: ['Crisp, with salt.', 'بطاطس مقرمشة مع الملح.'],
  'Chicken wings': ['Six wings, house sauce.', 'ستة أجنحة مع صوص المحل.'],
  'Gin and tonic': ['Gin, tonic, lime.', 'جن وتونيك وليمون أخضر.'],
  'Virgin mojito': ['Lime, mint, soda. No alcohol.', 'ليمون أخضر ونعناع وصودا، بدون كحول.'],
  'Passion cooler': ['Passion fruit, lime, soda.', 'باشن فروت وليمون وصودا.'],
  'Double apple': ['The classic, strong and sweet.', 'تفاحتين، الكلاسيكية: قوية وحلوة.'],
  'Grape and mint': ['Grape with fresh mint.', 'عنب مع نعناع منعش.'],
  'House mix': ['Grape, mint and a touch of rose.', 'عنب ونعناع مع لمسة ورد.'],
  'Beef burger': ['Beef patty, cheese, house sauce, sesame bun.', 'شريحة لحم وجبن وصوص المحل بخبز السمسم.'],
  'Chicken shawarma wrap': [
    'Chicken, garlic sauce, pickles, Arabic bread.',
    'شاورما دجاج مع ثومية ومخلل بالخبز العربي.',
  ],
  'Falafel wrap': ['Falafel, tahini, pickled turnip.', 'فلافل مع طحينة ولفت مخلل.'],
  'Loaded fries': ['Fries with cheese sauce and chicken.', 'بطاطس مع صوص الجبن والدجاج.'],
  'Breakfast buffet': [
    'Eggs, breads, fruit and hot dishes. Price for each guest.',
    'بيض وخبز وفواكه وأطباق ساخنة. السعر للشخص.',
  ],
  'Lunch buffet': [
    'Salads, mains and sweets. Price for each guest.',
    'سلطات وأطباق رئيسية وحلويات. السعر للشخص.',
  ],
  'Canapés, 6 pieces': ['Six small bites for each guest.', 'ست لقمات صغيرة لكل ضيف.'],
}

/** The library's recipe that a starter dish stands for. A buffet or a house mix has none. */
const LIBRARY: Record<string, string> = {
  Hummus: 'hummus',
  Fattoush: 'fattoush',
  'Lentil soup': 'lentil-soup',
  'Chicken shish tawook': 'shish-taouk',
  'Mixed grill': 'mixed-grill',
  'Grilled hammour': 'grilled-hammour',
  'Chicken biryani': 'chicken-biryani',
  'Umm Ali': 'umm-ali',
  Kunafa: 'kunafa',
  Water: 'still-water',
  'Soft drink': 'cola',
  'Fresh lemon mint': 'lemon-mint',
  'Karak tea': 'karak-tea',
  Espresso: 'espresso',
  'Flat white': 'flat-white',
  'Spanish latte': 'spanish-latte',
  'Iced Americano': 'iced-americano',
  'Butter croissant': 'butter-croissant',
  'Zaatar manakish': 'zaatar-manakish',
  'Cheese manakish': 'cheese-manakish',
  'Date cake': 'date-cake',
  Fries: 'french-fries',
  'Chicken wings': 'buffalo-wings',
  'House lager, pint': 'draught-lager',
  'House wine, glass': 'red-wine-glass',
  'Gin and tonic': 'gin-tonic',
  'Virgin mojito': 'virgin-mojito',
  'Double apple': 'shisha-double-apple',
  'Grape and mint': 'shisha-grape-mint',
  'Beef burger': 'classic-beef-burger',
  'Chicken shawarma wrap': 'chicken-shawarma-sandwich',
  'Falafel wrap': 'falafel-sandwich',
  'Loaded fries': 'loaded-fries',
}

const MILK = 'Milk: Full fat milk, Low fat milk, Oat milk 5, Almond milk 5'

/** The questions a guest is asked about a coffee, from the first day. */
const QUESTIONS: Record<string, { sizes?: string; choice?: string }> = {
  // The usual half and full of a grill.
  'Mixed grill': { sizes: 'Half 55, Full 95' },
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
  dishes: (SampleDish & {
    type: Section[2]
    sizes?: string
    choice?: string
    libraryKey?: string
    description: string
    descriptionAr: string
  })[]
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
        ...(LIBRARY[name] ? { libraryKey: LIBRARY[name] } : {}),
        description: DESCRIPTIONS[name]?.[0] ?? '',
        descriptionAr: DESCRIPTIONS[name]?.[1] ?? '',
      })),
    )
  return { type, dishes }
}
