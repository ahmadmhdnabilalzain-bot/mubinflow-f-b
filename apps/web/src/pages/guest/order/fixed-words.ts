/**
 * Allergens, diets and warnings in the further menu languages: a fixed list, never a machine's translation of the day.
 * Each is shown with the English beside it, so that a wrong word can never hide what is meant. No native speaker has
 * checked the list yet.
 */
import words from './fixed-words.json'

export const fixedWords = (lang: string): Record<string, string> =>
  (words as Record<string, Record<string, string>>)[lang] ?? {}
