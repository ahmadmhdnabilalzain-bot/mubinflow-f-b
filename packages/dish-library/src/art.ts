import type { Course } from './types.ts'

/**
 * Drawn placeholders, one clean plate, glass or cup for each course. They stand in until a venue adds its own photo or
 * an openly licensed one is fetched by scripts/library-pictures.ts. Drawn here, so there is nothing to licence.
 */

const page = (inside: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 640" width="640" height="640"><rect width="640" height="640" fill="#f3efe7"/>${inside}</svg>`

const circle = (cx: number, cy: number, r: number, fill: string) =>
  `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}"/>`

/** A plate seen from above with a few shapes of food on it. */
const plate = (food: string) =>
  page(
    `${circle(320, 332, 262, '#00000012')}${circle(320, 320, 262, '#ffffff')}<circle cx="320" cy="320" r="196" fill="#fbf9f5" stroke="#e6e0d5" stroke-width="4"/>${food}`,
  )

const bowl = (liquid: string, bits: string) =>
  page(
    `${circle(320, 332, 240, '#00000012')}${circle(320, 320, 240, '#ffffff')}${circle(320, 320, 182, liquid)}${bits}`,
  )

const blobs = (colour: string, points: readonly [number, number, number][]) =>
  points.map(([x, y, r]) => circle(x, y, r, colour)).join('')

/** A tall glass seen from the side. */
const glass = (drink: string, extra: string) =>
  page(
    `<ellipse cx="320" cy="556" rx="150" ry="18" fill="#00000012"/><path d="M196 110h248l-34 420a24 24 0 0 1-24 22H254a24 24 0 0 1-24-22Z" fill="#ffffffcc" stroke="#b9c3c6" stroke-width="8"/><path d="M212 210h216l-27 312a12 12 0 0 1-12 11H251a12 12 0 0 1-12-11Z" fill="${drink}"/>${extra}`,
  )

const cup = (drink: string) =>
  page(
    `<ellipse cx="320" cy="470" rx="230" ry="52" fill="#ffffff" stroke="#e6e0d5" stroke-width="4"/><path d="M170 250h300v90c0 84-66 140-150 140s-150-56-150-140Z" fill="#ffffff" stroke="#d9d2c5" stroke-width="6"/><path d="M470 280c90-10 90 110-16 106" fill="none" stroke="#d9d2c5" stroke-width="20"/><ellipse cx="320" cy="250" rx="150" ry="34" fill="${drink}" stroke="#ffffff" stroke-width="10"/><path d="M276 196c-24-34 22-52 0-90M352 196c-24-34 22-52 0-90" fill="none" stroke="#c9c1b2" stroke-width="12" stroke-linecap="round"/>`,
  )

export const DRAWINGS: Record<Course, string> = {
  breakfast: plate(
    `${circle(262, 300, 78, '#ffffff')}${circle(262, 300, 34, '#f2b233')}${circle(404, 356, 70, '#ffffff')}${circle(404, 356, 30, '#f2b233')}${blobs(
      '#c96a3a',
      [
        [386, 238, 30],
        [430, 262, 24],
      ],
    )}${blobs('#5f8f4e', [
      [270, 420, 24],
      [304, 438, 18],
    ])}`,
  ),
  starter: plate(
    `${circle(320, 320, 132, '#e7c98c')}${circle(320, 320, 82, '#d9b46c')}${circle(320, 320, 40, '#b98a2e')}${blobs(
      '#5f8f4e',
      [
        [384, 276, 16],
        [262, 372, 14],
        [300, 250, 12],
      ],
    )}${blobs('#b4452f', [
      [352, 356, 11],
      [276, 292, 9],
    ])}`,
  ),
  soup: bowl(
    '#c8702c',
    `${blobs('#e8a95a', [
      [282, 296, 38],
      [366, 354, 26],
    ])}${blobs('#5f8f4e', [
      [330, 270, 12],
      [352, 292, 9],
      [270, 362, 11],
    ])}`,
  ),
  salad: plate(
    `${blobs('#5f8f4e', [
      [278, 276, 66],
      [376, 300, 58],
      [300, 380, 62],
    ])}${blobs('#8bb568', [
      [356, 376, 44],
      [250, 340, 40],
    ])}${blobs('#c8442f', [
      [330, 298, 28],
      [382, 354, 22],
      [276, 386, 20],
    ])}${blobs('#f6f1e2', [
      [300, 318, 18],
      [364, 258, 16],
    ])}`,
  ),
  main: plate(
    `${circle(372, 332, 112, '#f0e2b6')}<path d="M168 262c60-70 190-40 160 44s-92 118-150 84-48-86-10-128Z" fill="#9a5a30"/>${blobs(
      '#5f8f4e',
      [
        [412, 236, 30],
        [446, 268, 22],
        [384, 224, 20],
      ],
    )}${blobs('#c8442f', [[300, 420, 30]])}`,
  ),
  side: plate(
    `<g fill="#eab54d">${[0, 1, 2, 3, 4, 5, 6]
      .map(
        (i) =>
          `<rect x="${214 + i * 30}" y="${228 + (i % 3) * 26}" width="20" height="170" rx="8" transform="rotate(${i * 6 - 18} ${224 + i * 30} 320)"/>`,
      )
      .join('')}</g>`,
  ),
  bakery: plate(
    `<path d="M170 372c10-108 86-150 150-150s140 42 150 150c-46 28-92-2-106-44-14 30-74 30-88 0-14 42-60 72-106 44Z" fill="#d89444"/><path d="M266 244l18 92M374 244l-18 92" stroke="#b6732c" stroke-width="12" stroke-linecap="round"/>`,
  ),
  dessert: plate(
    `<path d="M222 396 306 214l122 182Z" fill="#f4dfa9"/><path d="M262 310h106l22 34H246Z" fill="#a45f3d"/>${circle(306, 214, 26, '#b4452f')}${blobs('#5f8f4e', [[420, 404, 14]])}${blobs(
      '#b4452f',
      [
        [230, 420, 18],
        [270, 436, 14],
      ],
    )}`,
  ),
  hot_drink: cup('#8a5a36'),
  cold_drink: glass(
    '#c99a63',
    `<g fill="#ffffff99"><rect x="246" y="246" width="66" height="66" rx="10" transform="rotate(12 279 279)"/><rect x="330" y="300" width="62" height="62" rx="10" transform="rotate(-16 361 331)"/></g><path d="M372 66 326 320" stroke="#b4452f" stroke-width="16"/>`,
  ),
  juice: glass(
    '#f2a42c',
    `<circle cx="430" cy="130" r="62" fill="#f7c04a" stroke="#e98f14" stroke-width="14"/>`,
  ),
  mocktail: glass(
    '#8fc48a',
    `${blobs('#3f7d45', [
      [268, 240, 22],
      [336, 296, 18],
      [300, 380, 20],
    ])}<path d="M380 66 330 330" stroke="#5f8f4e" stroke-width="16"/>`,
  ),
  cocktail: page(
    `<ellipse cx="320" cy="560" rx="130" ry="18" fill="#00000012"/><path d="M150 140h340L320 340Z" fill="#ffffffcc" stroke="#b9c3c6" stroke-width="8"/><path d="M196 190h248L320 326Z" fill="#c0503f"/><path d="M320 340v200M230 548h180" stroke="#b9c3c6" stroke-width="14" stroke-linecap="round"/><circle cx="392" cy="178" r="26" fill="#7a9a3a"/>`,
  ),
  shisha: page(
    `<ellipse cx="300" cy="566" rx="150" ry="18" fill="#00000012"/><path d="M256 380h90l46 110c12 40-20 70-92 70s-104-30-92-70Z" fill="#3f7d8c"/><path d="M301 380V120" stroke="#8a8f94" stroke-width="22"/><path d="M262 108h78l-12-46h-54Z" fill="#9a5a30"/><rect x="262" y="200" width="78" height="18" rx="9" fill="#8a8f94"/><path d="M338 300c90 10 130 40 120 120s-50 90-90 40" fill="none" stroke="#6b3f2a" stroke-width="18" stroke-linecap="round"/>`,
  ),
}
