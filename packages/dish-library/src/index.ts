/** The Dish Library: well-known dishes and drinks, ready to copy into a menu. Data and pure rules only. */
export { type DishFacts, dietsAllowed, factsOf } from './derive.ts'
export { DISHES, libraryDish } from './dishes.ts'
export { INGREDIENTS, ingredientOf } from './ingredients.ts'
export { type IngredientMatch, inOwnUnit, matchIngredient, type OwnIngredient } from './match.ts'
export { type DishPicture, drawingOf, type FetchedPicture, pictureOf } from './pictures.ts'
export { type SearchFilter, searchDishes } from './search.ts'
export { normalize } from './text.ts'
export * from './types.ts'
