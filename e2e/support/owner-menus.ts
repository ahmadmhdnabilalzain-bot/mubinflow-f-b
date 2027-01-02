/**
 * The structure of each of the thirteen menus the product owner sent (docs/research/08), with made-up names and
 * prices: none of the venues' own words or pictures.
 */

export interface Size {
  name: string
  nameAr: string
  /** On top of the dish's price. */
  plus: number
}

export interface Group {
  kind: 'size' | 'choice' | 'extra'
  name: string
  nameAr: string
  options: Size[]
  onMenu?: boolean
}

export interface Dish {
  name: string
  nameAr: string
  price: number
  groups?: Group[]
  photo?: boolean
  /** Anything else of the dish's own fields. */
  facts?: Record<string, unknown>
}

export interface Section {
  name: string
  nameAr: string
  layout?: 'list' | 'grid' | 'framed'
  note?: string
  noteAr?: string
  adds?: Group
  picture?: boolean
  /** The dish shown big, by its English name. */
  featured?: string
  dishes: Dish[]
}

export interface OwnerMenu {
  key: string
  style?: Record<string, unknown>
  /** Sold from this day of next year, said in words. */
  fromSeptember?: boolean
  sections: Section[]
  /** Besides every section and dish name, what the phone and the paper must say, in each language. */
  says: { en: string[]; ar: string[] }
}

const size = (name: string, nameAr: string, plus: number): Size => ({ name, nameAr, plus })
const sizes = (...options: Size[]): Group => ({ kind: 'size', name: 'Size', nameAr: 'الحجم', options })
const dish = (name: string, nameAr: string, price: number, more: Partial<Dish> = {}): Dish => ({
  name,
  nameAr,
  price,
  ...more,
})

const packs = sizes(
  size('4 pack', '4 قطع', 0),
  size('6 pack', '6 قطع', 2_000),
  size('9 pack', '9 قطع', 4_500),
)
const pours = sizes(size('Half', 'نصف', 0), size('Pint', 'كبير', 1_500))
const glasses = (...all: [string, string, number][]) => sizes(...all.map((a) => size(...a)))

export const OWNER_MENUS: OwnerMenu[] = [
  {
    key: 'one price grid, extras told once',
    sections: [
      {
        name: 'Cinnamon rolls',
        nameAr: 'لفائف القرفة',
        layout: 'grid',
        note: 'Baked all day',
        noteAr: 'تُخبز طوال اليوم',
        adds: {
          kind: 'extra',
          name: 'Extra',
          nameAr: 'إضافة',
          options: [size('Syrup', 'شراب منكّه', 700), size('Espresso shot', 'جرعة إسبريسو', 500)],
        },
        dishes: [
          dish('Classic roll', 'لفافة كلاسيكية', 4_000, { groups: [packs] }),
          dish('Date roll', 'لفافة التمر', 4_000, { groups: [packs] }),
        ],
      },
    ],
    says: {
      en: ['Baked all day', '4 pack', '6 pack', '9 pack', 'Syrup', 'Espresso shot', '85.00'],
      ar: ['تُخبز طوال اليوم', '4 قطع', '9 قطع', 'شراب منكّه', 'أضف:'],
    },
  },
  {
    key: 'a calm list with photos',
    sections: [
      {
        name: 'Plates',
        nameAr: 'الأطباق',
        dishes: [
          dish('Herb chicken', 'دجاج بالأعشاب', 5_200, { photo: true }),
          dish('Lentil bowl', 'وعاء العدس', 3_400, { photo: true }),
        ],
      },
    ],
    says: { en: ['52.00', '34.00'], ar: ['52.00'] },
  },
  {
    key: 'letters after names, raw food, fees, one dish big',
    style: { signs: [{ sign: 'nuts', letter: 'N' }] },
    sections: [
      {
        name: 'Kitchen',
        nameAr: 'المطبخ',
        featured: 'One metre flatbread',
        dishes: [
          dish('Beef tartare', 'تارتار لحم البقر', 6_800, { facts: { raw: true } }),
          dish('One metre flatbread', 'مناقيش بطول متر', 12_500, { photo: true }),
          dish('Walnut salad', 'سلطة الجوز', 4_200, { facts: { allergens: ['tree_nuts'] } }),
        ],
      },
    ],
    says: {
      en: ['(N)', 'Raw or undercooked', 'may raise the risk of illness', 'municipality fee', '7%'],
      ar: ['نيّئ أو غير مطهو تماماً', 'رسوم البلدية', '7%'],
    },
  },
  {
    key: 'half and pint, drink facts, a framed group, an offer in the list',
    sections: [
      {
        name: 'Seasonal taps',
        nameAr: 'مشروبات الموسم',
        layout: 'framed',
        dishes: [
          dish('Wheat brew', 'مشروب القمح', 2_800, {
            facts: {
              type: 'drink',
              originCountry: 'BE',
              drinkStyle: 'Wheat',
              drinkStyleAr: 'قمح',
              abvBp: 0,
            },
          }),
        ],
      },
      {
        name: 'Draught',
        nameAr: 'من الصنبور',
        layout: 'grid',
        dishes: [
          dish('Malt lager', 'لاغر الشعير', 2_400, { groups: [pours], facts: { type: 'drink' } }),
          dish('A metre of glasses', 'متر من الأكواب', 11_000, { facts: { type: 'drink' } }),
        ],
      },
    ],
    says: { en: ['Half', 'Pint', 'Belgium', 'Wheat', '0% ABV'], ar: ['نصف', 'كبير', 'بلجيكا', 'قمح'] },
  },
  {
    key: 'both languages together, make it double, chilli, protein, a sentence of its own',
    style: {
      bothLanguages: true,
      signs: [{ sign: 'spicy', letter: 'S' }],
      highlightEn: 'Allergic? Tell us before we start the grill.',
      highlightAr: 'عندك حساسية؟ أخبرنا قبل أن نشعل الشواية.',
    },
    sections: [
      {
        name: 'Burgers',
        nameAr: 'برغر',
        dishes: [
          dish('Smash burger', 'برغر سماش', 4_500, {
            photo: true,
            facts: { calories: 720, proteinG: 38, diets: ['spicy'] },
            groups: [
              {
                kind: 'extra',
                name: 'Make it double',
                nameAr: 'اجعلها دبل',
                onMenu: true,
                options: [size('Double', 'دبل', 2_500)],
              },
            ],
          }),
        ],
      },
    ],
    says: {
      en: ['Allergic? Tell us', 'Double +', '25.00', '38 g protein', '720', '(S)', 'برغر سماش'],
      ar: ['عندك حساسية', 'دبل +', 'بروتين 38 غ', 'Smash burger'],
    },
  },
  {
    key: 'glass and bottle columns with empty places, drinks without alcohol apart',
    sections: [
      {
        name: 'Teas',
        nameAr: 'الشاي',
        layout: 'grid',
        dishes: [
          dish('Cold barley tea', 'شاي الشعير البارد', 1_800, {
            groups: [glasses(['150 ml', '150 مل', 0], ['Bottle', 'زجاجة', 6_000])],
            facts: { type: 'drink' },
          }),
          dish('Yuzu tea', 'شاي اليوزو', 2_200, {
            groups: [
              glasses(['150 ml', '150 مل', 0], ['300 ml', '300 مل', 1_200], ['Bottle', 'زجاجة', 7_000]),
            ],
            facts: { type: 'drink' },
          }),
        ],
      },
      {
        name: 'Without alcohol',
        nameAr: 'بدون كحول',
        dishes: [dish('Plum soda', 'صودا البرقوق', 2_600, { facts: { type: 'drink' } })],
      },
    ],
    says: { en: ['150 ml', '300 ml', 'Bottle'], ar: ['300 مل', 'زجاجة'] },
  },
  {
    key: 'plain figures, a price per kilogram, the weight in the name',
    style: { price: 'number' },
    sections: [
      {
        name: 'From the sea',
        nameAr: 'من البحر',
        dishes: [
          dish('Whole sea bream', 'سمك الدنيس كامل', 85_000, { facts: { soldBy: 'weight' } }),
          dish('Octopus 300 g', 'أخطبوط 300 غ', 14_500),
        ],
      },
    ],
    says: { en: ['850', '145'], ar: ['850', '145'] },
  },
  {
    key: 'long descriptions in both languages and a highlighted sentence',
    style: {
      highlightEn: 'Our bread leaves the oven as you order.',
      highlightAr: 'خبزنا يخرج من الفرن عند طلبك.',
    },
    sections: [
      {
        name: 'Pots',
        nameAr: 'القدور',
        dishes: [
          dish('Lamb in the clay pot', 'لحم بالمقلى', 5_600, {
            facts: {
              description:
                'Lamb cooked slowly with tomato, onion and our own spice mix, brought to the table still boiling.',
              descriptionAr:
                'لحم غنم مطهو على مهل مع الطماطم والبصل وخلطتنا من البهارات، يصل إلى المائدة وهو يغلي.',
            },
          }),
        ],
      },
    ],
    says: {
      en: ['Our bread leaves the oven', 'brought to the table still boiling'],
      ar: ['خبزنا يخرج من الفرن', 'يصل إلى المائدة وهو يغلي'],
    },
  },
  {
    key: 'part of a menu with a start date',
    sections: [
      {
        name: 'New breakfast',
        nameAr: 'الفطور الجديد',
        dishes: [
          dish('Saffron toast', 'توست الزعفران', 3_800, { facts: { availableFrom: 'SEPTEMBER' } }),
          dish('Egg tray', 'صينية البيض', 4_600),
        ],
      },
    ],
    says: { en: ['From 1 September'], ar: ['من 1 سبتمبر'] },
  },
  {
    key: 'dish numbers, photos for some',
    sections: [
      {
        name: 'Numbers',
        nameAr: 'الأرقام',
        dishes: [
          dish('Chicken rice', 'رز بالدجاج', 2_200, { photo: true, facts: { dishNumber: 1 } }),
          dish('Dal fry', 'دال مقلي', 1_400, { facts: { dishNumber: 2 } }),
          dish('Parotta', 'خبز باروتا', 300, { facts: { dishNumber: 3 } }),
        ],
      },
    ],
    says: { en: ['1.', '2.', '3.'], ar: ['1.', '3.'] },
  },
  {
    key: 'new, from 5 pm, serves two, a choice of breads, no discounts, several price lines',
    sections: [
      {
        name: 'Trays',
        nameAr: 'الصواني',
        dishes: [
          dish('Evening tray', 'صينية المساء', 9_500, {
            groups: [
              sizes(size('With bread', 'مع الخبز', 0), size('With rice', 'مع الأرز', 800)),
              {
                kind: 'choice',
                name: 'Two breads',
                nameAr: 'خبزان',
                options: [size('Khameer', 'خمير', 0), size('Chapati', 'شباتي', 0), size('Regag', 'رقاق', 0)],
              },
            ],
            facts: { servedFrom: '17:00', serves: 2, newUntil: '2099-01-01', noDiscounts: true },
          }),
        ],
      },
    ],
    says: {
      en: ['New', 'Serves 2', 'From 5 pm', 'Discounts not applicable', 'With bread', 'With rice', '103.00'],
      ar: ['جديد', 'يكفي 2', 'من 5 مساءً', 'لا يشمله أي خصم', 'مع الأرز'],
    },
  },
  {
    key: 'cards where the photo sells',
    sections: [
      {
        name: 'Favourites',
        nameAr: 'المفضلة',
        dishes: [
          dish('Luqaimat', 'لقيمات', 2_500, { photo: true }),
          dish('Balaleet', 'بلاليط', 2_800, { photo: true }),
        ],
      },
    ],
    says: { en: ['25.00', '28.00'], ar: ['25.00'] },
  },
  {
    key: 'a section picture with names, one dish with two breads as named lines',
    sections: [
      {
        name: 'Breakfast table',
        nameAr: 'مائدة الفطور',
        picture: true,
        dishes: [
          dish('Cheese and eggs', 'جبن وبيض', 4_200, {
            groups: [sizes(size('With chapati', 'مع الشباتي', 0), size('With khameer', 'مع الخمير', 200))],
          }),
          dish('Beans', 'فول', 2_400),
        ],
      },
    ],
    says: { en: ['With chapati', 'With khameer', '42.00', '44.00'], ar: ['مع الشباتي', 'مع الخمير'] },
  },
]
