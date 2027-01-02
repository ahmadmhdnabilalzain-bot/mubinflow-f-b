import type { Allergen, CheckProblem, Diet, Emirate } from '@mubinflow/contracts'
import {
  HEALTHY_CHILD_SHARE,
  type MenuRequirement,
  menuRules,
  type PorkStatus,
  startsLater,
} from '@mubinflow/uae-rules'
import { nameHints } from './name-hints.ts'

export interface BranchFacts {
  id: string
  emirate: Emirate
  insideHotel: boolean
  openedOn?: string | null | undefined
  alcoholLicensed: boolean
  /** From the food safety record. Left out: pork is allowed, and a hotel is taken to be tourism licensed. */
  porkStatus?: PorkStatus | undefined
  tourismLicensed?: boolean | undefined
}

export interface Named {
  id: string
  name: string
  nameAr: string | null
}

export interface ItemFacts extends Named {
  dishNumber?: number | null
  type: string
  soldBy: string
  priceFils: number
  description: string | null
  descriptionAr: string | null
  imageFileId: string | null
  allergens: readonly string[]
  allergensConfirmed: boolean
  containsAlcohol: boolean
  containsPork: boolean
  calories: number | null
  calorieMethod?: string | null | undefined
  calorieEvidenceFileId?: string | null | undefined
  forChildren?: boolean | undefined
  healthyApprovedOn?: string | null | undefined
  diets: readonly string[]
  notInBranches: readonly string[]
  groups: readonly (Named & { options: readonly { name: string; nameAr: string | null }[] })[]
  /** How many dishes can still be chosen in each step of a set menu. */
  comboSteps: readonly { min: number; choices: number; alcoholChoices?: number }[]
}

export interface SectionFacts extends Named {
  items: readonly ItemFacts[]
}

export interface MenuFacts extends Named {
  /** The owner asked to be held to the healthy minimums, not only warned. */
  holdHealthyRule?: boolean | undefined
  /** The branches the menu reaches. */
  branches: readonly BranchFacts[]
  sections: readonly SectionFacts[]
}

const ARABIC = /\p{Script=Arabic}/u
const hasArabic = (text: string | null) => text !== null && ARABIC.test(text)

const SEAFOOD: readonly Allergen[] = ['fish', 'crustaceans', 'molluscs']
/** A dish with one of these may not be called that. Somebody with an allergy trusts the word on the menu. */
const RULED_OUT: Partial<Record<Diet, readonly Allergen[]>> = {
  gluten_free: ['gluten'],
  dairy_free: ['milk'],
  vegetarian: SEAFOOD,
  vegan: [...SEAFOOD, 'milk', 'eggs'],
}
const MEATLESS: readonly string[] = ['vegetarian', 'vegan'] satisfies Diet[]

function claimsTooMuch(item: ItemFacts): boolean {
  if (item.containsPork && item.diets.some((d) => MEATLESS.includes(d))) return true
  // A halal claim on a dish with pork or alcohol in it misleads somebody about their faith.
  const notHalal = item.containsPork || item.containsAlcohol || item.type === 'alcohol'
  if (notHalal && item.diets.includes('halal')) return true
  return item.diets.some((d) => RULED_OUT[d as Diet]?.some((a) => item.allergens.includes(a)))
}

function problem(
  kind: CheckProblem['kind'],
  about: Named,
  code: string,
  severity: CheckProblem['severity'] = 'error',
  date: string | null = null,
): CheckProblem {
  return { severity, code, kind, id: about.id, name: about.name, nameAr: about.nameAr, date }
}

/** What the rules of these branches ask for. true: publishing is refused without it. */
function required(branches: readonly BranchFacts[], day: string): Map<MenuRequirement, boolean> {
  const all = new Map<MenuRequirement, boolean>()
  for (const branch of branches) {
    for (const rule of menuRules(branch, day)) all.set(rule.requirement, rule.blocks)
  }
  return all
}

export function checkItem(item: ItemFacts, branches: readonly BranchFacts[], day: string): CheckProblem[] {
  const sold = branches.filter((b) => !item.notInBranches.includes(b.id))
  const rules = required(sold, day)
  const found: CheckProblem[] = []
  const add = (code: string, severity?: CheckProblem['severity'], date?: string) =>
    found.push(problem('item', item, code, severity, date ?? null))
  const severity = (r: MenuRequirement) => (rules.get(r) ? 'error' : 'warning')

  if (rules.has('arabic_names') && !hasArabic(item.nameAr))
    add('missing_arabic_name', severity('arabic_names'))
  if (rules.has('allergens_marked') && !item.allergensConfirmed) {
    add('allergens_not_checked', severity('allergens_marked'))
  }
  if (claimsTooMuch(item)) add('diet_contradicts_allergens')
  if (item.containsPork) {
    if (sold.some((b) => b.porkStatus === 'stand_alone')) add('pork_stand_alone')
    else if (sold.some((b) => b.porkStatus === 'no_permit')) add('pork_no_permit')
  }
  if (item.calories !== null && rules.has('calories') && !item.calorieMethod) {
    add('missing_calorie_method', 'warning')
  }
  if (item.calories !== null && rules.has('calorie_evidence') && !item.calorieEvidenceFileId) {
    add('missing_calorie_evidence', 'warning')
  }
  // The logo belongs to a recipe the authority approved.
  if (rules.has('healthy_option') && item.diets.includes('healthy') && !item.healthyApprovedOn) {
    add('healthy_not_approved', 'warning')
  }
  if (item.calories === null) {
    if (rules.has('calories')) add('missing_calories', severity('calories'))
    else {
      const from = sold.map((b) => startsLater('calories', b.emirate, day)).find(Boolean)
      if (from) add('calories_soon', 'warning', from)
    }
  }
  if (item.type === 'alcohol' || item.containsAlcohol) {
    if (rules.has('no_alcohol')) add('alcohol_not_allowed', severity('no_alcohol'))
    else if (sold.some((b) => !b.alcoholLicensed)) add('alcohol_unlicensed')
  }
  if (item.priceFils === 0 && item.soldBy !== 'open') add('no_price', 'warning')
  if (!item.imageFileId) add('no_picture', 'warning')
  if (item.description && !item.descriptionAr) add('missing_arabic_description', 'warning')
  if (item.comboSteps.some((s) => s.choices < s.min)) add('combo_without_choices')
  // A set that lets a guest have two drinks for one price.
  const drinks = item.comboSteps.reduce((n, s) => n + (s.alcoholChoices ? Math.max(1, s.min) : 0), 0)
  if (drinks > 1 && rules.has('single_drinks')) add('several_drinks', severity('single_drinks'))
  if (rules.has('arabic_names')) {
    for (const group of item.groups) {
      if (!hasArabic(group.nameAr) || group.options.some((o) => !hasArabic(o.nameAr))) {
        found.push(problem('group', group, 'missing_arabic_option', severity('arabic_names')))
      }
    }
  }
  return found
}

/** Everything that is missing or wrong on one menu, most serious first. Each problem is listed once. */
export function checkMenu(menu: MenuFacts, day: string): CheckProblem[] {
  const rules = required(menu.branches, day)
  const found: CheckProblem[] = []
  if (rules.has('arabic_names') && !hasArabic(menu.nameAr)) {
    found.push(problem('menu', menu, 'missing_arabic_name'))
  }
  if (menu.sections.every((s) => s.items.length === 0)) found.push(problem('menu', menu, 'empty_menu'))
  const healthy = menu.holdHealthyRule ? 'error' : 'warning'
  const children = menu.sections.flatMap((s) => s.items).filter((i) => i.forChildren)
  if (
    rules.has('healthy_option') &&
    children.filter((i) => i.diets.includes('healthy')).length < children.length * HEALTHY_CHILD_SHARE
  ) {
    found.push(problem('menu', menu, 'kids_healthy_share', healthy))
  }
  for (const section of menu.sections) {
    if (section.items.length === 0) continue
    if (rules.has('arabic_names') && !hasArabic(section.nameAr)) {
      found.push(problem('section', section, 'missing_arabic_name'))
    }
    const pork = section.items.filter((i) => i.containsPork).length
    if (rules.has('pork_apart') && pork > 0 && pork < section.items.length) {
      // Mixing them misleads a guest about what they may eat: a rule, not advice.
      found.push(problem('section', section, 'pork_not_apart', 'error'))
    }
    if (rules.has('healthy_option') && !section.items.some((i) => i.diets.includes('healthy'))) {
      found.push(problem('section', section, 'no_healthy_option', healthy))
    }
    for (const item of section.items) found.push(...checkItem(item, menu.branches, day))
  }
  found.push(...nameHints(menu.sections.flatMap((s) => s.items)))
  const unique = new Map(found.map((p) => [`${p.code}:${p.id}`, p]))
  return [...unique.values()].sort((a, b) => a.severity.localeCompare(b.severity))
}
