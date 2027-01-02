/**
 * Drawn pictures that are good enough to go live with until a venue has photos: a shape that says what kind of thing
 * it is (skewers, a burger, a salad bowl, a tall glass) in colours that say what is in it. Drawn here, so there is
 * nothing to licence. A key reads "drawing-<shape>-<colour>-<second colour>".
 */

export const COLOURS = {
  white: '#f8f6f0',
  cream: '#f3e3bd',
  sand: '#e4c58a',
  gold: '#e6a93c',
  saffron: '#f2bd33',
  orange: '#ee8a2a',
  red: '#cc4434',
  darkred: '#8e2433',
  pink: '#ee8c9c',
  green: '#5b9149',
  lime: '#a9c95a',
  herb: '#6f8f3a',
  brown: '#9a5b2e',
  dark: '#5c3520',
  black: '#33251f',
  grey: '#c3b9a5',
  purple: '#7b4b8e',
  blue: '#3f7fc4',
  aqua: '#bfe3ea',
  amber: '#c97a22',
} as const
export type Colour = keyof typeof COLOURS

const c = (name: Colour) => COLOURS[name]
const OUTLINE = '#c9bfae'

const circle = (x: number, y: number, r: number, fill: string, extra = '') =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" ${extra}/>`
const oval = (x: number, y: number, rx: number, ry: number, fill: string, extra = '') =>
  `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${fill}" ${extra}/>`
const box = (x: number, y: number, w: number, h: number, r: number, fill: string, extra = '') =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" ${extra}/>`
const path = (d: string, fill: string, extra = '') => `<path d="${d}" fill="${fill}" ${extra}/>`
const line = (d: string, colour: string, width: number) =>
  `<path d="${d}" fill="none" stroke="${colour}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`
const many = (
  points: readonly (readonly [number, number])[],
  draw: (x: number, y: number, i: number) => string,
) => points.map(([x, y], i) => draw(x, y, i)).join('')

const shadow = (y = 552, rx = 210) => oval(320, y, rx, 24, '#00000018')
const plate = () =>
  `${oval(320, 334, 278, 274, '#00000014')}${circle(320, 320, 274, '#ffffff', `stroke="${OUTLINE}" stroke-width="5"`)}${circle(320, 320, 214, '#fbf8f2', 'stroke="#e9e2d5" stroke-width="4"')}`
const herbs = (points: readonly (readonly [number, number])[], r = 13) =>
  many(points, (x, y, i) => circle(x, y, r - (i % 2) * 3, c('green')))
const steam = (x: number, y: number) =>
  line(`M${x} ${y}c-26-30 24-48 0-84M${x + 70} ${y}c-26-30 24-48 0-84`, '#b9b0a0', 12)
const bowlSide = (liquid: string, inside: string) =>
  `${shadow(540, 220)}${path('M86 300h468c0 140-104 236-234 236S86 440 86 300Z', '#ffffff', `stroke="${OUTLINE}" stroke-width="7"`)}${oval(320, 300, 234, 78, '#ffffff', `stroke="${OUTLINE}" stroke-width="7"`)}${oval(320, 304, 206, 60, liquid)}${inside}`
const tall = (liquid: string, inside: string, over = '') =>
  `${shadow(574, 140)}${path('M188 104h264l-36 450a24 24 0 0 1-24 22H248a24 24 0 0 1-24-22Z', '#ffffffb8', 'stroke="#9fb0b6" stroke-width="9"')}${path('M206 192h228l-29 356a12 12 0 0 1-12 11H247a12 12 0 0 1-12-11Z', liquid)}${inside}${over}`
const ice = () =>
  many(
    [
      [240, 226],
      [330, 270],
      [262, 340],
    ],
    (x, y, i) => box(x, y, 68, 68, 12, '#ffffff8c', `transform="rotate(${i * 22 - 18} ${x + 34} ${y + 34})"`),
  )
const straw = (colour: string) => line('M388 52 330 330', colour, 18)
const slice = (x: number, y: number, rind: string, flesh: string) =>
  `${circle(x, y, 66, flesh, `stroke="${rind}" stroke-width="15"`)}${line(`M${x - 48} ${y}h96M${x} ${y - 48}v96M${x - 34} ${y - 34}l68 68M${x + 34} ${y - 34}l-68 68`, '#ffffffaa', 5)}`
const cupSide = (liquid: string, art: string, small: boolean) => {
  const w = small ? 100 : 160
  const h = small ? 120 : 172
  const top = small ? 300 : 254
  return `${oval(320, top + h + 30, w + 90, 46, '#ffffff', `stroke="${OUTLINE}" stroke-width="6"`)}${path(`M${320 - w} ${top}h${w * 2}v${h * 0.35}c0 ${h * 0.44}-${w * 0.44} ${h * 0.65}-${w} ${h * 0.65}s-${w}-${h * 0.21}-${w}-${h * 0.65}Z`, '#ffffff', `stroke="${OUTLINE}" stroke-width="7"`)}${line(`M${320 + w} ${top + 24}c90-10 90 ${h * 0.62}-22 ${h * 0.6}`, OUTLINE, 22)}${oval(320, top, w, small ? 24 : 36, liquid, 'stroke="#ffffff" stroke-width="11"')}${art}${steam(284, top - 56)}`
}
const meatChunk = (x: number, y: number, colour: string, angle = 12) =>
  `${box(x - 34, y - 30, 68, 60, 20, colour, `transform="rotate(${angle} ${x} ${y})"`)}${line(`M${x - 16} ${y - 10}l28 22`, '#00000040', 7)}`
const drumstick = (x: number, y: number, colour: string, angle: number) =>
  `<g transform="rotate(${angle} ${x} ${y})">${line(`M${x + 50} ${y}h80`, '#f3ead8', 26)}${circle(x + 134, y - 12, 17, '#f3ead8')}${circle(x + 134, y + 12, 17, '#f3ead8')}${oval(x, y, 82, 56, colour)}${oval(x - 20, y - 16, 34, 20, '#ffffff33')}</g>`
const prawn = (x: number, y: number, angle: number) =>
  `<g transform="rotate(${angle} ${x} ${y})">${line(`M${x - 44} ${y + 24}C${x - 66} ${y - 50} ${x + 52} ${y - 62} ${x + 52} ${y + 10}`, '#f08a5d', 36)}${line(`M${x - 30} ${y - 24}l12 22M${x} ${y - 34}l4 24M${x + 30} ${y - 22}l-8 20`, '#ffffff99', 6)}${path(`M${x + 44} ${y + 8}l36 30-40 12Z`, '#d9603a')}</g>`

type Draw = (a: string, b: string) => string

const SHAPES: Record<string, Draw> = {
  burger: (a) =>
    `${shadow(536, 230)}${box(112, 432, 416, 82, 40, '#d59344')}${box(98, 372, 444, 62, 30, a)}${path('M108 372h424l-52 48-40-42-52 40-56-40-48 38Z', c('gold'))}${path('M92 360q30-34 58 0t58 0t58 0t58 0t58 0t58 0t58 0t58 0v-30H92Z', c('lime'))}${box(112, 306, 416, 28, 14, c('red'))}${path('M104 304c0-118 100-176 216-176s216 58 216 176Z', '#e0a052')}${many(
      [
        [220, 200],
        [290, 170],
        [370, 182],
        [432, 226],
        [262, 244],
        [350, 236],
      ],
      (x, y, i) => oval(x, y, 13, 7, '#fbedc8', `transform="rotate(${i * 30} ${x} ${y})"`),
    )}`,
  pizza: (a, b) =>
    `${shadow(566, 250)}${circle(320, 320, 262, '#dfa552')}${circle(320, 320, 224, a)}${circle(320, 320, 204, '#f6dc8e')}${many(
      [
        [240, 220],
        [382, 208],
        [420, 330],
        [356, 428],
        [230, 404],
        [210, 310],
        [318, 310],
        [322, 178],
      ],
      (x, y, i) => (b === c('pink') ? prawn(x, y, i * 47) : circle(x, y, i % 3 === 0 ? 34 : 28, b)),
    )}${line('M320 58v524M93 189l454 262M547 189 93 451', '#d99b45', 7)}`,
  skewers: (a, b) =>
    `${plate()}${many(
      [
        [0, 230],
        [1, 330],
        [2, 430],
      ],
      (row, y) =>
        `${line(`M96 ${y + 34}L548 ${y - 34}`, '#b08850', 12)}${many(
          [
            [188, y + 20],
            [262, y + 9],
            [336, y - 2],
            [410, y - 13],
          ],
          (x, cy, i) => (i % 2 === 1 && row !== 1 ? meatChunk(x, cy, b, -9) : meatChunk(x, cy, a, -9)),
        )}`,
    )}${herbs([
      [500, 210],
      [524, 240],
      [134, 452],
    ])}`,
  kofta: (a, b) =>
    `${plate()}${many(
      [
        [0, 246],
        [1, 340],
        [2, 434],
      ],
      (_, y) =>
        `${line(`M110 ${y + 24}L540 ${y - 40}`, '#b08850', 12)}${line(`M168 ${y + 14}L470 ${y - 31}`, a, 58)}${line(`M204 ${y - 10}l14 30M268 ${y - 20}l14 30M332 ${y - 30}l14 30M396 ${y - 40}l14 30`, '#00000040', 8)}`,
    )}${circle(488, 432, 42, b)}${herbs([
      [160, 188],
      [196, 168],
      [510, 380],
    ])}`,
  grill: (a, b) =>
    `${plate()}${path('M150 300c30-110 150-118 160-30s-40 140-110 116-66-36-50-86Z', c('dark'))}${line('M176 300l96-72M196 346l104-78', '#00000055', 10)}${line('M272 296l-2 2M146 392l-34 34', '#f3ead8', 22)}${line('M330 430l150-150', '#b08850', 12)}${many(
      [
        [352, 408],
        [402, 358],
        [452, 308],
      ],
      (x, y) => meatChunk(x, y, a, -45),
    )}${line('M190 470h220', c('brown'), 52)}${circle(420, 200, 44, c('red'))}${circle(352, 176, 30, b)}${herbs(
      [
        [470, 230],
        [250, 180],
      ],
    )}`,
  rice: (a, b) => {
    const egg = (x: number, y: number) =>
      `${oval(x, y, 52, 40, '#ffffff', `stroke="${OUTLINE}" stroke-width="5"`)}${circle(x, y, 20, c('gold'))}`
    const topping =
      b === c('white')
        ? `${egg(260, 296)}${egg(378, 300)}${egg(316, 368)}`
        : b === c('brown') || b === c('dark')
          ? many(
              [
                [270, 282],
                [350, 262],
                [376, 336],
                [292, 350],
              ],
              (x, y, i) => meatChunk(x, y, b, i * 31),
            )
          : b === c('gold')
            ? `${drumstick(270, 300, c('amber'), -18)}${drumstick(340, 362, c('gold'), 14)}`
            : b === c('pink')
              ? `${prawn(266, 286, -10)}${prawn(372, 300, 60)}${prawn(300, 374, 190)}`
              : b === c('sand')
                ? `${path('M168 340c60-86 210-92 286-6l56-40v100l-56-38c-76 82-228 76-286-10Z', b, `stroke="${c('brown')}" stroke-width="7"`)}${circle(218, 326, 11, c('black'))}`
                : many(
                    [
                      [256, 280],
                      [344, 252],
                      [396, 330],
                      [306, 330],
                      [250, 370],
                    ],
                    (x, y, i) => box(x, y, 40, 40, 12, [c('orange'), c('green'), c('red')][i % 3] as string),
                  )
    return `${plate()}${path('M112 400c20-170 110-236 208-236s188 66 208 236c-60 60-356 60-416 0Z', a)}${many(
      [
        [180, 370],
        [230, 220],
        [300, 196],
        [420, 250],
        [462, 372],
        [200, 292],
        [440, 306],
        [318, 420],
      ],
      (x, y, i) => box(x, y, 24, 8, 4, '#ffffffb0', `transform="rotate(${i * 41} ${x} ${y})"`),
    )}${topping}${herbs([
      [214, 414],
      [424, 410],
      [324, 190],
    ])}`
  },
  curry: (a, b) =>
    bowlSide(
      a,
      `${many(
        [
          [224, 296],
          [300, 322],
          [376, 292],
          [430, 320],
          [276, 274],
        ],
        (x, y, i) => box(x - 26, y - 18, 52, 36, 16, b, `transform="rotate(${i * 27} ${x} ${y})"`),
      )}${line('M190 320q66 34 126-8t130-10', '#ffffffa0', 9)}${herbs([
        [340, 268],
        [246, 330],
      ])}${steam(268, 190)}`,
    ),
  soup: (a, b) =>
    `${bowlSide(
      a,
      `${many(
        [
          [260, 296],
          [366, 316],
          [316, 280],
        ],
        (x, y) => oval(x, y, 24, 12, b),
      )}${herbs(
        [
          [224, 318],
          [406, 296],
        ],
        10,
      )}`,
    )}${steam(268, 190)}${line('M446 292 580 152', '#aeb6ba', 26)}`,
  salad: (a, b) =>
    `${shadow(540, 230)}${many(
      [
        [170, 280],
        [236, 214],
        [330, 190],
        [420, 220],
        [474, 288],
        [300, 262],
        [390, 270],
        [220, 300],
      ],
      (x, y, i) =>
        path(
          `M${x - 66} ${y + 30}c-10-70 40-104 66-84 30-34 86 6 66 44 34 30-2 70-40 52-30 26-82 16-92-12Z`,
          i % 2 ? c('lime') : a,
        ),
    )}${many(
      [
        [222, 262],
        [352, 236],
        [430, 300],
        [288, 300],
      ],
      (x, y) => `${circle(x, y, 30, c('red'))}${circle(x - 8, y - 8, 8, '#ffffff66')}`,
    )}${many(
      [
        [292, 220],
        [390, 304],
        [190, 304],
      ],
      (x, y, i) => box(x, y, 34, 34, 7, b, `transform="rotate(${i * 30} ${x} ${y})"`),
    )}${path('M88 312h464c-6 130-108 226-232 226S94 442 88 312Z', '#ffffff', `stroke="${OUTLINE}" stroke-width="7"`)}${line('M130 368q190 70 380 0', '#e9e2d5', 10)}`,
  dip: (a, b) =>
    `${plate()}${circle(320, 320, 186, a, 'stroke="#00000018" stroke-width="5"')}${line('M320 192c80 0 132 56 132 128s-56 124-128 124-112-48-112-108 44-98 100-98 80 34 80 76-30 66-66 66', '#ffffff70', 26)}${oval(320, 318, 52, 40, c('gold'))}${many(
      [
        [296, 306],
        [334, 328],
        [330, 300],
      ],
      (x, y) => circle(x, y, 17, b),
    )}${herbs(
      [
        [424, 250],
        [222, 390],
      ],
      16,
    )}`,
  flatbread: (a, b) =>
    `${shadow(520, 260)}${oval(320, 320, 268, 196, '#dfa552')}${oval(320, 318, 232, 164, a)}${many(
      [
        [200, 274],
        [268, 228],
        [356, 240],
        [432, 286],
        [402, 380],
        [310, 410],
        [220, 378],
        [300, 318],
        [370, 320],
        [236, 326],
        [330, 272],
      ],
      (x, y, i) => circle(x, y, i % 2 ? 13 : 20, b),
    )}`,
  wrap: (a, b) =>
    `${shadow(540, 210)}<g transform="rotate(-34 320 320)">${box(206, 120, 228, 430, 110, '#ead3a0', 'stroke="#c9a561" stroke-width="8"')}${oval(320, 150, 104, 46, '#f6e6c0')}${many(
      [
        [270, 146],
        [330, 132],
        [372, 158],
        [308, 168],
      ],
      (x, y, i) => circle(x, y, 27, [a, c('green'), c('red'), b][i] as string),
    )}${path('M206 370q114 60 228 0v110q-10 70-114 70t-114-70Z', '#ffffff', `stroke="${OUTLINE}" stroke-width="6"`)}${line('M230 430q90 36 180 0', a, 12)}</g>`,
  sandwich: (a, b) =>
    `${shadow(536, 240)}${many(
      [
        [86, 0],
        [270, 1],
      ],
      (x) =>
        `${path(`M${x} 480 ${x + 142} 164 ${x + 284} 480Z`, '#d9a055')}${path(`M${x + 26} 462 ${x + 142} 204 ${x + 258} 462Z`, '#f6e2b0')}${line(`M${x + 68} 420q74 34 148 0`, c('lime'), 26)}${line(`M${x + 86} 382q56 26 112 0`, a, 30)}${line(`M${x + 102} 344q40 20 80 0`, b, 22)}`,
    )}`,
  hotdog: (a, b) =>
    `${shadow(500, 260)}${box(70, 300, 500, 150, 74, '#d59344')}${box(52, 262, 536, 92, 46, a)}${line('M110 306q34-40 68 0t68 0t68 0t68 0t68 0t68 0', b, 18)}${box(90, 340, 460, 74, 37, '#e6ad60')}`,
  taco: (a, b) =>
    `${shadow(520, 250)}${many(
      [
        [172, 0],
        [320, 1],
        [468, 2],
      ],
      (x) =>
        `${herbs(
          [
            [x - 46, 268],
            [x - 16, 246],
            [x + 20, 250],
            [x + 50, 270],
          ],
          24,
        )}${circle(x - 22, 280, 24, b)}${circle(x + 24, 284, 24, a)}${path(`M${x - 92} 296h184c0 92-40 170-92 170s-92-78-92-170Z`, '#eebd55', 'stroke="#c98f2c" stroke-width="7"')}`,
    )}`,
  fries: (a, b) =>
    `${shadow(556, 180)}${many(
      [
        [196, 150],
        [234, 106],
        [272, 140],
        [310, 90],
        [348, 132],
        [386, 100],
        [424, 160],
        [254, 180],
        [368, 184],
      ],
      (x, y, i) =>
        box(
          x,
          y,
          34,
          250,
          12,
          i % 2 ? '#f4c04a' : c('gold'),
          `transform="rotate(${(x - 320) / 11} ${x} 420)"`,
        ),
    )}${path('M168 300q152 64 304 0l-36 240q-116 22-232 0Z', a)}${circle(320, 430, 52, b)}`,
  nuggets: (a, b) =>
    `${plate()}${many(
      [
        [232, 250],
        [356, 214],
        [418, 322],
        [282, 352],
        [208, 378],
        [374, 416],
      ],
      (x, y, i) =>
        `${path(`M${x - 58} ${y}c-4-36 30-56 62-42 40-12 66 24 48 52 6 34-36 48-62 30-34 14-58-12-48-40Z`, a, `transform="rotate(${i * 53} ${x} ${y})"`)}${circle(x - 14, y - 10, 7, '#ffffff55')}${circle(x + 18, y + 8, 6, '#00000030')}`,
    )}${circle(208, 210, 52, '#ffffff', `stroke="${OUTLINE}" stroke-width="5"`)}${circle(208, 210, 36, b)}`,
  drumsticks: (a, b) =>
    `${plate()}${drumstick(240, 244, a, -24)}${drumstick(300, 340, a, 8)}${drumstick(238, 428, a, 22)}${circle(448, 212, 50, b)}${herbs(
      [
        [452, 416],
        [486, 390],
      ],
    )}`,
  roast: (a, b) =>
    `${plate()}${path('M158 330c10-110 120-150 200-120s110 116 60 180-180 78-230 30c-26-24-32-52-30-90Z', a)}${oval(272, 266, 76, 40, '#ffffff2e')}${drumstick(360, 396, a, 24)}${line('M196 268q-44 20-38 78', '#00000025', 14)}${circle(464, 226, 40, b)}${herbs(
      [
        [178, 210],
        [212, 188],
        [190, 450],
      ],
    )}`,
  fish: (a, b) =>
    `${plate()}<g transform="rotate(-18 320 320)">${path('M116 320c66-112 250-126 330-26l90-66v184l-90-66c-80 100-264 86-330-26Z', a, `stroke="${c('brown')}" stroke-width="7"`)}${circle(182, 298, 14, c('black'))}${line('M240 258q-36 62 0 124', '#00000035', 10)}${line('M294 282l30 72M344 284l30 66', '#00000040', 11)}</g>${slice(232, 452, b, '#f7e36a')}${herbs(
      [
        [420, 438],
        [452, 412],
        [188, 190],
      ],
    )}`,
  fillet: (a, b) =>
    `${plate()}${box(178, 226, 290, 168, 74, a, `stroke="${c('brown')}" stroke-width="6" transform="rotate(-14 320 310)"`)}${line('M238 292l60 66M306 272l60 66M374 252l56 60', '#00000033', 11)}${slice(236, 440, c('saffron'), '#f7e36a')}${many(
      [
        [408, 420],
        [446, 390],
        [462, 432],
      ],
      (x, y) => circle(x, y, 26, b),
    )}`,
  prawns: (a, b) =>
    `${plate()}${circle(320, 330, 150, a)}${prawn(250, 244, -30)}${prawn(392, 258, 55)}${prawn(404, 392, 140)}${prawn(262, 408, 215)}${circle(320, 326, 46, b)}${herbs(
      [
        [320, 196],
        [188, 328],
      ],
    )}`,
  steak: (a, b) =>
    `${plate()}${path('M144 300c14-100 146-130 262-92s128 148 40 190-118-6-190 24-122-26-112-122Z', '#f1d9b5')}${path('M166 302c14-82 132-108 232-76s108 118 34 152-104-8-170 20-104-20-96-96Z', a)}${line('M226 262l150 146M290 238l134 128M200 318l96 92', '#00000055', 14)}${circle(200, 452, 26, b)}${circle(252, 470, 24, b)}${herbs(
      [
        [448, 196],
        [476, 222],
      ],
    )}`,
  liver: (a, b) =>
    `${plate()}${many(
      [
        [238, 260],
        [346, 228],
        [412, 320],
        [292, 342],
        [226, 392],
        [366, 418],
      ],
      (x, y, i) => box(x - 44, y - 24, 88, 48, 22, a, `transform="rotate(${i * 49} ${x} ${y})"`),
    )}${many(
      [
        [296, 264],
        [372, 348],
        [262, 420],
      ],
      (x, y, i) => line(`M${x - 40} ${y}q40-36 80 0`, i % 2 ? b : c('cream'), 16),
    )}${herbs([
      [420, 230],
      [200, 310],
    ])}`,
  skillet: (a, b) =>
    `${shadow(536, 250)}${line('M500 420 606 500', c('black'), 42)}${circle(300, 300, 236, c('black'))}${circle(300, 300, 204, a)}${many(
      [
        [236, 238],
        [382, 262],
        [280, 386],
      ],
      (x, y) =>
        `${path(`M${x - 66} ${y}c-6-44 40-64 74-50 44-6 66 34 50 62-4 44-56 52-82 32-34 4-52-14-42-44Z`, '#fdfbf4')}${circle(x, y, 27, b)}`,
    )}${herbs([
      [336, 188],
      [188, 344],
      [398, 378],
    ])}`,
  omelette: (a, b) =>
    `${plate()}${path('M120 334c30-130 170-178 300-126 74 30 110 92 98 126-130 86-268 86-398 0Z', a)}${line('M150 336q170 74 340 0', '#d99b2c', 10)}${many(
      [
        [232, 280],
        [300, 244],
        [372, 268],
        [420, 310],
        [288, 320],
      ],
      (x, y, i) => circle(x, y, 13, i % 2 ? b : c('green')),
    )}`,
  pasta: (a, b) =>
    `${plate()}${circle(320, 322, 160, '#f0cf7a')}${many(
      [
        [0, 262],
        [1, 296],
        [2, 330],
        [3, 364],
        [4, 398],
      ],
      (i, y) => line(`M196 ${y}q44-46 88 0t88 0t82-6`, i % 2 ? '#e9b94f' : '#f8dc8c', 17),
    )}${path('M246 300c10-52 60-66 100-48s74 46 44 86-74 22-104 30-52-26-40-68Z', a)}${many(
      [
        [282, 296],
        [348, 286],
        [326, 344],
      ],
      (x, y) => circle(x, y, 22, b),
    )}${herbs([
      [316, 262],
      [376, 322],
    ])}`,
  noodles: (a, b) =>
    `${bowlSide(
      a,
      `${line('M170 300q40-34 80 0t80 0t80 0t60-4M190 328q40-30 78 0t78 0t80-4M214 276q38-26 74 0t74 0t64 2', '#f4d17c', 13)}${circle(248, 290, 34, '#fdfbf4')}${circle(248, 290, 16, c('orange'))}${box(352, 264, 66, 42, 14, b)}${herbs(
        [
          [318, 322],
          [412, 318],
        ],
      )}`,
    )}${line('M318 262 556 92M360 278 592 134', '#a9743c', 17)}`,
  sushi: (a, b) =>
    `${shadow(520, 270)}${box(66, 406, 508, 56, 16, '#a9743c')}${many(
      [
        [152, 292],
        [320, 292],
        [488, 292],
        [236, 180],
        [404, 180],
      ],
      (x, y, i) =>
        `${circle(x, y + 30, 82, b)}${circle(x, y + 30, 62, c('white'))}${circle(x - 14, y + 24, 22, a)}${circle(x + 18, y + 40, 18, i % 2 ? c('lime') : c('gold'))}`,
    )}`,
  sashimi: (a) =>
    `${plate()}${many(
      [
        [218, 0],
        [290, 1],
        [362, 2],
      ],
      (x) =>
        `<g transform="rotate(-24 ${x} 320)">${box(x - 30, 196, 66, 240, 30, a)}${line(`M${x - 18} 246l42 24M${x - 18} 306l42 24M${x - 18} 366l42 24`, '#ffffffa0', 8)}</g>`,
    )}${circle(442, 408, 40, c('lime'))}${herbs([
      [188, 214],
      [214, 192],
    ])}`,
  dumplings: (a, b) =>
    `${plate()}${many(
      [
        [232, 250],
        [396, 262],
        [244, 390],
        [408, 398],
      ],
      (x, y) =>
        `${path(`M${x - 74} ${y + 36}c0-68 40-96 74-96s74 28 74 96q-74 30-148 0Z`, a, `stroke="${c('sand')}" stroke-width="6"`)}${line(`M${x - 38} ${y - 30}l10 26M${x - 12} ${y - 48}l4 30M${x + 16} ${y - 46}l-6 30M${x + 42} ${y - 28}l-12 24`, c('sand'), 8)}`,
    )}${circle(320, 320, 40, b)}`,
  triangles: (a, b) =>
    `${plate()}${many(
      [
        [236, 258],
        [396, 250],
        [250, 396],
        [406, 400],
      ],
      (x, y, i) =>
        `<g transform="rotate(${i * 38 - 20} ${x} ${y})">${path(`M${x} ${y - 82}l86 138q-86 30-172 0Z`, a, `stroke="${c('brown')}" stroke-width="8" stroke-linejoin="round"`)}${line(`M${x - 46} ${y + 40}q46 18 92 0`, '#00000030', 9)}${circle(x, y - 4, 12, b)}</g>`,
    )}`,
  rolls: (a, b) =>
    `${plate()}${many(
      [
        [0, 232],
        [1, 306],
        [2, 380],
      ],
      (i, y) =>
        `<g transform="rotate(${i * 9 - 16} 320 ${y})">${box(158, y - 30, 320, 62, 31, a, `stroke="${c('brown')}" stroke-width="6"`)}${oval(450, y + 1, 18, 24, b)}${line(`M214 ${y - 20}l26 42M296 ${y - 20}l26 42`, '#00000025', 8)}</g>`,
    )}${circle(218, 452, 44, '#ffffff', `stroke="${OUTLINE}" stroke-width="5"`)}${circle(218, 452, 30, c('red'))}`,
  balls: (a, b) =>
    `${plate()}${many(
      [
        [248, 252],
        [372, 240],
        [214, 362],
        [324, 342],
        [430, 344],
        [278, 438],
        [388, 432],
      ],
      (x, y) =>
        `${circle(x, y, 62, a)}${circle(x - 18, y - 20, 14, '#ffffff33')}${circle(x + 14, y + 6, 6, '#00000038')}${circle(x - 8, y + 24, 5, '#00000038')}`,
    )}${line('M196 250q70 40 130-12t140 34', b, 14)}`,
  slabs: (a, b) =>
    `${plate()}${many(
      [
        [222, 0],
        [320, 1],
        [418, 2],
      ],
      (x, i) =>
        `<g transform="rotate(${i * 12 - 14} ${x} 320)">${box(x - 46, 204, 92, 226, 24, a, `stroke="${c('gold')}" stroke-width="7"`)}${line(`M${x - 28} 262l56-22M${x - 28} 326l56-22M${x - 28} 390l56-22`, c('brown'), 13)}</g>`,
    )}${circle(210, 450, 30, b)}${circle(440, 190, 30, b)}${herbs([
      [320, 178],
      [320, 462],
    ])}`,
  bread: (a, b) =>
    `${shadow(520, 250)}${many(
      [
        [0, 410],
        [1, 350],
        [2, 290],
      ],
      (i, y) => `${oval(320 + i * 14 - 14, y, 238, 92, a, `stroke="${c('brown')}" stroke-width="7"`)}`,
    )}${many(
      [
        [230, 270],
        [318, 244],
        [404, 282],
        [300, 318],
        [382, 238],
        [196, 310],
      ],
      (x, y, i) => oval(x, y, i % 2 ? 17 : 27, i % 2 ? 9 : 15, b),
    )}`,
  loaf: (a, b) =>
    `${shadow(520, 250)}${path('M92 468V312c0-110 100-158 228-158s228 48 228 158v156q-228 40-456 0Z', a, `stroke="${c('brown')}" stroke-width="9"`)}${line('M196 220q30 54 14 108M300 188q30 58 14 122M406 206q30 54 14 112', b, 24)}`,
  croissant: (a, b) =>
    `${shadow(500, 260)}${path('M78 404c10-150 116-236 242-236s232 86 242 236c-70 34-130-6-150-70-26 40-158 40-184 0-20 64-80 104-150 70Z', a, `stroke="${c('brown')}" stroke-width="9" stroke-linejoin="round"`)}${line('M228 196q-26 70 0 140M320 170v186M412 196q26 70 0 140', c('brown'), 13)}${many(
      [
        [254, 226],
        [348, 214],
        [408, 262],
        [216, 280],
      ],
      (x, y) => circle(x, y, 11, b),
    )}`,
  muffin: (a, b) =>
    `${shadow(550, 180)}${path('M176 326h288l-40 220H216Z', b)}${line('M228 340l18 196M290 340l8 198M352 340l-8 198M414 340l-18 196', '#00000030', 9)}${path('M136 330c-26-66 26-112 70-108 12-76 78-100 130-78 60-30 130 10 130 74 60 6 68 82 36 112Z', a)}${many(
      [
        [224, 262],
        [300, 196],
        [378, 238],
        [430, 286],
        [290, 288],
      ],
      (x, y) => circle(x, y, 16, c('dark')),
    )}`,
  cookie: (a, b) =>
    `${plate()}${circle(320, 320, 176, a, `stroke="${c('brown')}" stroke-width="8"`)}${many(
      [
        [254, 240],
        [370, 232],
        [420, 340],
        [310, 320],
        [236, 368],
        [350, 424],
      ],
      (x, y, i) => box(x - 24, y - 22, 48, 44, 16, b, `transform="rotate(${i * 37} ${x} ${y})"`),
    )}`,
  square: (a, b) =>
    `${plate()}${path('M170 268l130-62 172 60-128 68Z', b)}${path('M170 268l174 66v112l-174-66Z', a)}${path('M344 334l128-68v112l-128 68Z', a)}${path('M344 334l128-68v112l-128 68Z', '#00000030')}${many(
      [
        [266, 260],
        [330, 240],
        [392, 272],
      ],
      (x, y) => circle(x, y, 15, c('lime')),
    )}`,
  cake: (a, b) =>
    `${shadow(522, 240)}${path('M96 342 438 190l106 96v188L96 520Z', a)}${path('M96 342 438 190l106 96-368 76Z', b)}${line('M100 420l444-56M100 470l444-64', c('cream'), 20)}${circle(372, 230, 34, c('red'))}${line('M372 200q10-34 40-40', c('green'), 10)}`,
  pudding: (a, b) =>
    `${shadow(550, 170)}${path('M166 262h308l-40 262q-114 26-228 0Z', '#ffffffb0', 'stroke="#9fb0b6" stroke-width="8"')}${path('M188 300h264l-30 210q-102 18-204 0Z', a)}${oval(320, 296, 136, 40, b)}${many(
      [
        [270, 290],
        [320, 276],
        [374, 296],
        [318, 310],
      ],
      (x, y, i) => circle(x, y, 13, i % 2 ? c('green') : c('red')),
    )}`,
  tray: (a, b) =>
    `${shadow(560, 240)}${circle(320, 320, 256, '#c9a066')}${circle(320, 320, 226, a)}${line('M140 200l360 240M200 120l330 220M110 310l300 200M500 200 140 440M440 120 110 340M530 310 230 510', '#a9691c', 8)}${many(
      [
        [320, 250],
        [250, 320],
        [392, 320],
        [320, 392],
        [320, 320],
      ],
      (x, y) => circle(x, y, 24, b),
    )}`,
  scoops: (a, b) =>
    `${shadow(556, 160)}${circle(244, 270, 100, a)}${circle(396, 270, 100, b)}${circle(320, 168, 100, '#f7ead0', 'stroke="#e4d3ac" stroke-width="5"')}${circle(286, 138, 26, '#ffffff77')}${path('M140 304h360c-6 92-84 150-180 150s-174-58-180-150Z', '#ffffff', `stroke="${OUTLINE}" stroke-width="7"`)}${box(288, 448, 64, 66, 6, '#ffffff', `stroke="${OUTLINE}" stroke-width="6"`)}${oval(320, 530, 108, 20, '#ffffff', `stroke="${OUTLINE}" stroke-width="6"`)}`,
  pancakes: (a, b) =>
    `${shadow(536, 260)}${oval(320, 474, 262, 58, '#ffffff', `stroke="${OUTLINE}" stroke-width="6"`)}${many(
      [
        [0, 434],
        [1, 378],
        [2, 322],
        [3, 266],
      ],
      (_, y) => `${box(142, y - 28, 356, 58, 29, '#dfa552')}${line(`M164 ${y - 24}h312`, '#f1c476', 12)}`,
    )}${path('M166 250q154-66 308 0 0 34-40 30-8 70-42 58t-26-44q-60 22-108 0-2 82-40 68t-18-70q-42 0-34-42Z', a)}${circle(284, 210, 30, b)}${circle(356, 220, 26, b)}`,
  waffle: (a, b) =>
    `${plate()}${box(162, 162, 316, 316, 46, '#e8b055', `stroke="${c('brown')}" stroke-width="9" transform="rotate(12 320 320)"`)}<g transform="rotate(12 320 320)">${line('M268 178v284M372 178v284M178 268h284M178 372h284', '#c2852f', 22)}</g>${line('M206 262q80-60 130 20t110 50', a, 30)}${circle(262, 392, 34, b)}${circle(398, 226, 30, b)}`,
  fruit: (a, b) =>
    `${shadow(540, 220)}${circle(236, 262, 78, c('red'))}${circle(368, 236, 86, a)}${circle(434, 300, 58, c('lime'))}${many(
      [
        [206, 318],
        [280, 300],
        [344, 326],
        [404, 336],
      ],
      (x, y, i) => circle(x, y, 40, i % 2 ? b : c('purple')),
    )}${path('M96 326h448c-10 124-108 214-224 214S106 450 96 326Z', '#ffffff', `stroke="${OUTLINE}" stroke-width="7"`)}`,
  granola: (a, b) =>
    bowlSide(
      a,
      `${many(
        [
          [212, 300],
          [262, 322],
          [292, 280],
          [238, 280],
          [312, 318],
        ],
        (x, y) => circle(x, y, 20, c('amber')),
      )}${many(
        [
          [372, 288],
          [418, 312],
          [360, 328],
        ],
        (x, y) => circle(x, y, 27, b),
      )}${slice(438, 258, c('saffron'), c('cream'))}`,
    ),
  dates: (a, b) =>
    `${plate()}${many(
      [
        [224, 250],
        [322, 228],
        [246, 340],
        [350, 320],
        [272, 428],
      ],
      (x, y, i) =>
        `${oval(x, y, 60, 36, a, `transform="rotate(${i * 24 - 30} ${x} ${y})"`)}${oval(x - 14, y - 12, 18, 7, '#ffffff40')}`,
    )}${path('M408 372h96l-14 84q-34 14-68 0Z', '#ffffff', `stroke="${OUTLINE}" stroke-width="7"`)}${oval(456, 374, 46, 13, b)}`,
  espresso: (a) => cupSide(a, '', true),
  coffee: (a, b) =>
    cupSide(
      a,
      `${path('M320 272c-44-24-70-34-46-46 18-10 38 0 46 10 8-10 28-20 46-10 24 12-2 22-46 46Z', b)}`,
      false,
    ),
  mug: (a) => cupSide(a, '', false),
  finjan: (a, b) =>
    `${shadow(540, 260)}${path('M174 220c-20 90-56 120-56 180 0 74 50 128 128 128s128-54 128-128c0-60-36-90-56-180Z', '#d8a641', `stroke="${c('brown')}" stroke-width="8"`)}${path('M186 220q60-96 120 0Z', '#e7bd5c', `stroke="${c('brown')}" stroke-width="8"`)}${circle(246, 136, 20, b)}${line('M132 392C64 360 78 260 152 236', '#d8a641', 26)}${line('M356 320q60-20 92-96', '#d8a641', 30)}${path('M400 390h170l-34 136q-52 18-102 0Z', '#ffffff', `stroke="${OUTLINE}" stroke-width="8"`)}${oval(485, 394, 78, 20, a)}`,
  tea: (a, b) =>
    `${shadow(544, 210)}${oval(320, 500, 210, 46, '#ffffff', `stroke="${OUTLINE}" stroke-width="7"`)}${path('M212 180h216c-10 70-42 96-42 140s52 60 42 140q-108 50-216 0c-10-80 42-96 42-140s-32-70-42-140Z', '#ffffff9a', 'stroke="#9fb0b6" stroke-width="9"')}${path('M228 220h184c-14 46-36 70-36 106 0 40 46 58 38 122q-94 38-188 0c-8-64 38-82 38-122 0-36-22-60-36-106Z', a)}${path('M330 230q52-62 96-40-22 62-96 40Z', b)}${steam(284, 152)}`,
  iced: (a, b) =>
    tall(
      a,
      `${ice()}${b === c('white') ? path('M212 262q54 34 108 0t108 0l4-68H208Z', '#f3e6d4') : ''}`,
      straw(b === c('white') ? c('dark') : b),
    ),
  juice: (a, b) => tall(a, '', `${slice(444, 132, b, a)}${straw('#ffffff')}`),
  shake: (a, b) =>
    tall(
      a,
      line('M222 300q60 60 120 0t80 20', b, 16),
      `${path('M196 196c-20-52 34-80 66-56 0-62 96-72 112-16 54-24 92 34 60 72Z', '#fdf8ee', `stroke="${OUTLINE}" stroke-width="7"`)}${circle(330, 82, 27, c('red'))}${line('M420 66 372 190', b, 18)}`,
    ),
  cooler: (a, b) =>
    tall(
      a,
      `${ice()}${many(
        [
          [262, 250],
          [368, 300],
          [298, 420],
          [360, 470],
        ],
        (x, y, i) => oval(x, y, 30, 15, b, `transform="rotate(${i * 55} ${x} ${y})"`),
      )}`,
      `${straw(c('green'))}${slice(440, 128, c('green'), '#d9ec9a')}`,
    ),
  can: (a, b) =>
    `${shadow(566, 140)}${box(196, 88, 248, 474, 46, a)}${box(214, 72, 212, 38, 16, '#c9ced2')}${box(214, 540, 212, 30, 13, '#c9ced2')}${path('M196 250q124 100 248-20v130q-124 120-248 20Z', b)}${box(228, 118, 34, 400, 17, '#ffffff38')}`,
  bottle: (a, b) =>
    `${shadow(578, 130)}${box(278, 38, 84, 54, 12, b)}${path('M286 88h68v70c0 34 78 60 78 120v264q0 34-34 34H242q-34 0-34-34V278c0-60 78-86 78-120Z', a, 'stroke="#00000030" stroke-width="7"')}${box(208, 320, 224, 142, 0, '#ffffffe8')}${circle(320, 391, 42, b)}${box(238, 252, 26, 250, 13, '#ffffff40')}`,
  martini: (a, b) =>
    `${shadow(566, 140)}${path('M122 130h396L320 362Z', '#ffffffa0', 'stroke="#9fb0b6" stroke-width="10" stroke-linejoin="round"')}${path('M174 190h292L320 346Z', a)}${line('M320 362v182M224 552h192', '#9fb0b6', 18)}${line('M352 240 440 92', c('brown'), 9)}${circle(362, 222, 30, b)}`,
  tumbler: (a, b) =>
    `${shadow(546, 180)}${path('M160 196h320l-26 324q-4 22-28 22H214q-24 0-28-22Z', '#ffffffa8', 'stroke="#9fb0b6" stroke-width="10"')}${path('M176 330h288l-16 188q-2 10-14 10H206q-12 0-14-10Z', a)}${box(232, 300, 100, 100, 20, '#ffffff9c', 'transform="rotate(-14 282 350)"')}${box(330, 344, 90, 90, 18, '#ffffff8a', 'transform="rotate(20 375 389)"')}${slice(450, 198, b, c('cream'))}`,
  shot: (a, b) =>
    `${shadow(536, 130)}${path('M218 240h204l-28 284q-74 20-148 0Z', '#ffffffa8', 'stroke="#9fb0b6" stroke-width="10"')}${path('M232 320h176l-19 188q-69 14-138 0Z', a)}${slice(452, 478, b, c('cream'))}`,
  beer: (a, b) =>
    `${shadow(566, 190)}${line('M424 246c110-10 120 190-4 210', '#9fb0b6', 34)}${box(160, 150, 272, 410, 30, '#ffffffa8', 'stroke="#9fb0b6" stroke-width="10"')}${box(182, 208, 228, 330, 16, a)}${many(
      [
        [184, 170],
        [244, 134],
        [316, 156],
        [384, 132],
        [412, 180],
        [292, 118],
      ],
      (x, y) => circle(x, y, 52, '#fdf8ea'),
    )}${line('M228 250v240M296 250v240M364 250v240', b, 14)}`,
  wine: (a) =>
    `${shadow(566, 130)}${path('M204 84h232c24 150-10 268-116 268S180 234 204 84Z', '#ffffffa0', 'stroke="#9fb0b6" stroke-width="10"')}${path('M200 196h240c-10 90-48 142-120 142s-110-52-120-142Z', a)}${line('M320 352v190M228 550h184', '#9fb0b6', 18)}${line('M240 118q-14 60 0 112', '#ffffffb0', 12)}`,
  flute: (a, b) =>
    `${shadow(566, 110)}${path('M252 60h136l-16 250q-6 62-52 62t-52-62Z', '#ffffffa0', 'stroke="#9fb0b6" stroke-width="10"')}${path('M260 140h120l-12 166q-4 48-48 48t-48-48Z', a)}${line('M320 372v170M240 550h160', '#9fb0b6', 18)}${many(
      [
        [296, 190],
        [338, 232],
        [312, 280],
        [348, 168],
      ],
      (x, y) => circle(x, y, 9, '#ffffffc0'),
    )}${circle(420, 92, 34, b)}`,
  shisha: (a, b) =>
    `${shadow(576, 150)}${path('M256 392h94l48 108c14 44-22 72-96 72s-108-28-94-72Z', a, 'stroke="#00000040" stroke-width="7"')}${line('M303 392V132', '#8a8f94', 24)}${box(262, 216, 84, 20, 10, '#8a8f94')}${oval(303, 178, 66, 14, '#aeb6ba')}${path('M262 118h82l-14-48h-54Z', c('brown'))}${many(
      [
        [284, 66],
        [320, 62],
      ],
      (x, y) => box(x - 16, y - 20, 32, 24, 5, c('black')),
    )}${line('M344 312c100 10 150 40 136 124s-56 96-100 44M480 436l44-96', c('dark'), 20)}${circle(140, 170, 78, b, `stroke="#ffffff" stroke-width="12"`)}${path('M132 96q40-44 70-28-14 42-70 28Z', c('green'))}${line('M200 70c-24-28 26-34 4-58M430 96c-40-30 30-56-6-84', '#c3bcae', 11)}`,
}

/** The tile behind a drawing: one gentle tone for food, sweets, drinks and shisha, readable on light and dark. */
const TILE: Record<string, string> = {
  espresso: '#e9dfd2',
  coffee: '#e9dfd2',
  mug: '#e9dfd2',
  finjan: '#e9dfd2',
  tea: '#e9dfd2',
  iced: '#ddeaec',
  juice: '#ddeaec',
  shake: '#ddeaec',
  cooler: '#ddeaec',
  can: '#ddeaec',
  bottle: '#ddeaec',
  martini: '#e6e0ee',
  tumbler: '#e6e0ee',
  shot: '#e6e0ee',
  beer: '#e6e0ee',
  wine: '#e6e0ee',
  flute: '#e6e0ee',
  shisha: '#dde5e4',
}

export const SHAPE_NAMES = Object.keys(SHAPES)

export const drawingKey = (shape: string, a: Colour, b: Colour) => `drawing-${shape}-${a}-${b}`

/** The drawing behind a picture key, if the key names one. */
export function drawingOf(key: string): string | undefined {
  const [prefix, shape = '', a = '', b = '', rest] = key.split('-')
  if (prefix !== 'drawing' || rest !== undefined) return undefined
  if (!Object.hasOwn(SHAPES, shape) || !Object.hasOwn(COLOURS, a) || !Object.hasOwn(COLOURS, b))
    return undefined
  const inside = (SHAPES[shape] as Draw)(c(a as Colour), c(b as Colour))
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 640" width="640" height="640"><rect width="640" height="640" fill="${TILE[shape] ?? '#efe9de'}"/>${inside}</svg>`
}
