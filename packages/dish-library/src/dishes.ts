import { CAFE } from './dishes/cafe.ts'
import { DRINKS } from './dishes/drinks.ts'
import { EAST_ASIA } from './dishes/east-asia.ts'
import { GULF } from './dishes/gulf.ts'
import { LEVANT } from './dishes/levant.ts'
import { MIDDLE_EAST } from './dishes/middle-east.ts'
import { SOUTH_ASIA } from './dishes/south-asia.ts'
import { UAE_MENUS } from './dishes/uae-menus.ts'
import { WESTERN } from './dishes/western.ts'
import type { LibraryDish } from './types.ts'

export const DISHES: readonly LibraryDish[] = [
  ...GULF,
  ...LEVANT,
  ...MIDDLE_EAST,
  ...SOUTH_ASIA,
  ...EAST_ASIA,
  ...WESTERN,
  ...CAFE,
  ...DRINKS,
  ...UAE_MENUS,
]

const BY_KEY = new Map(DISHES.map((d) => [d.key, d]))

export const libraryDish = (key: string): LibraryDish | undefined => BY_KEY.get(key)
