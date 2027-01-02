/**
 * Which allergens have to be declared. Research 02 §3.1, "Allergen list (conflict)": nine are named in a Dubai
 * Municipality document; five more come from secondary accounts of the Gulf standard, with no date of adoption
 * found. All fourteen can be marked either way; the difference is what the owner is told.
 */
import type { Allergen } from '@mubinflow/contracts'
import { ALLERGENS } from '@mubinflow/core'
import type { Confidence, Dated } from './rule.ts'

export interface AllergenRule extends Dated {
  mandatory: boolean
}

const confirmed: AllergenRule = {
  mandatory: true,
  validFrom: '2013-01-01',
  source: 'Dubai Municipality schools guideline (research 02, §3.1)',
  confidence: 'official' as Confidence,
}
const reported: AllergenRule = {
  mandatory: false,
  validFrom: '2013-01-01',
  source:
    'Secondary accounts of GSO 9 and GSO 2810:2025; date of adoption in the UAE not found (research 02, §3.1)',
  confidence: 'unclear' as Confidence,
}

export const ALLERGEN_RULES: Record<Allergen, AllergenRule> = {
  gluten: confirmed,
  crustaceans: confirmed,
  eggs: confirmed,
  fish: confirmed,
  peanuts: confirmed,
  soy: confirmed,
  milk: confirmed,
  tree_nuts: confirmed,
  sesame: confirmed,
  celery: reported,
  mustard: reported,
  sulphites: reported,
  molluscs: reported,
  lupin: reported,
}

export const mandatoryAllergens = (day: string): Allergen[] =>
  ALLERGENS.filter((a) => ALLERGEN_RULES[a].mandatory && ALLERGEN_RULES[a].validFrom <= day)
