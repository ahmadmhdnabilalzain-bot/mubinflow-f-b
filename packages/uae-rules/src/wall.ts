/**
 * What must be seen on the wall of a venue: papers, signs and notices (E93).
 * Source: docs/research/02-uae-food-safety-licensing-labour-privacy.md. Only some duties to display were found in it.
 * Where it says nothing about hanging a paper, the item is marked "unclear": the screen asks the owner to check with the
 * authority, and they can say a branch does not need it.
 */
import { type Applies, appliesTo, type BranchProfile, type Text } from './licences.ts'
import type { Dated } from './rule.ts'

export interface WallRule extends Dated {
  key: string
  kind: 'paper' | 'sign'
  name: Text
  /** Licences whose date the posted paper must still show. The first the branch holds counts. */
  papers?: readonly string[]
  /** A sign this product can print. */
  print?: 'pork' | 'shisha'
  applies: Applies
}

const t = (en: string, ar: string): Text => ({ en, ar })
const R = 'Research 02'
const from = '2020-01-01'

export const WALL_RULES: readonly WallRule[] = [
  {
    key: 'wall_trade_licence',
    kind: 'paper',
    name: t('Trade licence', 'الرخصة التجارية'),
    papers: [
      'trade_licence_dxb',
      'trade_licence_auh',
      'trade_licence_shj',
      'trade_licence_other',
      'zone_licence',
    ],
    applies: {},
    validFrom: from,
    source: `${R} §2.1 (no rule on display found)`,
    confidence: 'unclear',
  },
  {
    key: 'wall_food_permit',
    kind: 'paper',
    name: t('Food establishment permit', 'تصريح المنشأة الغذائية'),
    papers: ['food_permit_dxb', 'food_permit_auh', 'food_permit_other'],
    applies: {},
    validFrom: from,
    source: `${R} §2 (no rule on display found)`,
    confidence: 'unclear',
  },
  {
    key: 'wall_civil_defence',
    kind: 'paper',
    name: t('Civil defence certificate', 'شهادة الدفاع المدني'),
    papers: ['civil_defence'],
    applies: {},
    validFrom: from,
    source: `${R} §2 (no rule on display found)`,
    confidence: 'unclear',
  },
  {
    key: 'wall_zadna',
    kind: 'sign',
    name: t('Zadna rating with its code', 'تقييم زادنا مع الرمز'),
    applies: { emirates: ['AUH'] },
    validFrom: '2023-01-01',
    source: `${R} FS9 (ADAFSA)`,
    confidence: 'official',
  },
  {
    key: 'wall_fsi_rak',
    kind: 'paper',
    name: t(
      'Certificate of the Food Safety In-charge, at the entrance',
      'شهادة المسؤول عن سلامة الغذاء عند المدخل',
    ),
    papers: ['fsi_rak'],
    applies: { emirates: ['RAK'] },
    validFrom: '2025-10-01',
    source: `${R} RAK FSI (Oct 2025)`,
    confidence: 'official',
  },
  {
    key: 'wall_shisha_age',
    kind: 'sign',
    name: t('No shisha under 18, at the entrance', 'لافتة منع الشيشة لمن هم دون 18 عند المدخل'),
    print: 'shisha',
    applies: { anyOf: ['shisha'] },
    validFrom: '2014-01-01',
    source: `${R} S1 (Cabinet Decision 24/2013)`,
    confidence: 'official',
  },
  {
    key: 'wall_pork_only',
    kind: 'sign',
    name: t('"Pork products only" sign', 'لافتة "منتجات لحم الخنزير فقط"'),
    print: 'pork',
    applies: { anyOf: ['pork'] },
    validFrom: '2013-01-01',
    source: `${R} M3 (Dubai Food Code)`,
    confidence: 'official',
  },
  {
    key: 'wall_allergens',
    kind: 'sign',
    name: t(
      'Allergen information on show, or ready to hand over',
      'معلومات مسببات الحساسية معروضة أو جاهزة للتقديم',
    ),
    applies: { emirates: ['DXB'] },
    validFrom: '2013-01-01',
    source: `${R} M2 (Dubai Food Code)`,
    confidence: 'official',
  },
  {
    key: 'wall_prices',
    kind: 'sign',
    name: t('Prices clearly shown', 'الأسعار معروضة بوضوح'),
    applies: {},
    validFrom: from,
    source: `${R} C3`,
    confidence: 'reported',
  },
  {
    key: 'wall_alcohol_licence',
    kind: 'paper',
    name: t('Alcohol licence', 'رخصة المشروبات الكحولية'),
    papers: ['alcohol_licence_dxb', 'alcohol_licence_auh', 'alcohol_licence_rak', 'alcohol_licence_north'],
    applies: { anyOf: ['alcohol'] },
    validFrom: from,
    source: `${R} §2 (no rule on display found)`,
    confidence: 'unclear',
  },
]

export const wallRulesFor = (profile: BranchProfile, day: string): WallRule[] =>
  WALL_RULES.filter((r) => appliesTo(r, profile) && r.validFrom <= day && (!r.validTo || r.validTo >= day))
