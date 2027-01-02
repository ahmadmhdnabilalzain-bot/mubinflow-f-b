import type { PrintableMenu } from '@mubinflow/contracts'
import { menuPrice, menuWord, type PriceStyle } from '@mubinflow/core'

type Section = PrintableMenu['sections'][number]
type Dish = Section['items'][number]

export const SHAPES = { square: [1080, 1080], tall: [1080, 1920] } as const
export type Shape = keyof typeof SHAPES

const MARGIN = 64
const ROW = 104
const HEAD = 300
const FOOT = 90

/** A photo gives up height to the dishes, down to this and no further. */
const LEAST_PHOTO = 320

/** How many dishes a picture holds, and so how many pictures a section needs. */
export function picturePages<T>(dishes: readonly T[], shape: Shape, withPhoto: boolean): T[][] {
  const height = SHAPES[shape][1]
  const room = Math.max(1, Math.floor((height - HEAD - FOOT - (withPhoto ? LEAST_PHOTO : 0)) / ROW))
  return Array.from({ length: Math.max(1, Math.ceil(dishes.length / room)) }, (_, i) =>
    dishes.slice(i * room, (i + 1) * room),
  )
}

/** As tall as the dishes leave room for, and never taller than the photo is wide enough for. */
function photoHeight(shape: Shape, dishes: number): number {
  const [width, height] = SHAPES[shape]
  return Math.max(LEAST_PHOTO, Math.min(Math.round((width * 9) / 16), height - HEAD - FOOT - dishes * ROW))
}

const priceOf = (dish: Dish, style: PriceStyle) => {
  if (dish.marketPrice || dish.soldBy === 'open') return ''
  const figures = dish.sizes.length > 0 ? dish.sizes.map((s) => s.priceFils) : [dish.priceFils]
  return figures.map((f) => menuPrice(f, style)).join(' / ')
}

/** Writes one line that must not run past its room: long names are set smaller, never cut. */
function line(
  canvas: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  options: { size: number; room: number; align?: CanvasTextAlign; rtl?: boolean; bold?: boolean },
) {
  canvas.textAlign = options.align ?? 'left'
  canvas.direction = options.rtl ? 'rtl' : 'ltr'
  canvas.font = `${options.bold ? 700 : 400} ${options.size}px system-ui, "Noto Sans Arabic", sans-serif`
  canvas.fillText(text, x, y, options.room)
}

export interface PictureInput {
  menu: PrintableMenu
  section: Section
  dishes: readonly Dish[]
  /** The section's own photo, already loaded. */
  photo: HTMLImageElement | null
  logo: HTMLImageElement | null
  shape: Shape
}

/** Our page lays it out; the photos are the venue's own. */
export function drawMenuPicture(canvas: CanvasRenderingContext2D, input: PictureInput) {
  const { menu, section, shape } = input
  const [width, height] = SHAPES[shape]
  const style = menu.style?.price ?? 'decimals'
  canvas.fillStyle = '#fffdf8'
  canvas.fillRect(0, 0, width, height)
  canvas.fillStyle = '#1a1a1a'
  const middle = width / 2
  const room = width - MARGIN * 2
  if (input.logo) {
    const h = 80
    const w = Math.min((input.logo.width / input.logo.height) * h, room)
    canvas.drawImage(input.logo, middle - w / 2, 40, w, h)
  } else {
    line(canvas, menu.brandName, middle, 100, { size: 44, room, align: 'center', bold: true })
  }
  line(canvas, section.name, middle, 190, { size: 64, room, align: 'center', bold: true })
  if (section.nameAr)
    line(canvas, section.nameAr, middle, 264, { size: 56, room, align: 'center', rtl: true, bold: true })
  let y = HEAD
  if (input.photo) {
    const h = photoHeight(shape, input.dishes.length)
    // Cut from the middle, never stretched.
    const source = input.photo
    const cut = Math.min(source.height, (source.width * h) / width)
    canvas.drawImage(source, 0, (source.height - cut) / 2, source.width, cut, 0, y, width, h)
    y += h
  }
  for (const dish of input.dishes) {
    const english = `${dish.dishNumber ? `${dish.dishNumber}. ` : ''}${dish.name}${dish.isNew ? ` · ${menuWord('new', 'en')}` : ''}`
    line(canvas, english, MARGIN, y + 44, { size: 38, room: room * 0.62, bold: true })
    line(canvas, priceOf(dish, style), width - MARGIN, y + 44, {
      size: 36,
      room: room * 0.35,
      align: 'right',
      bold: true,
    })
    if (dish.nameAr)
      line(canvas, dish.nameAr, width - MARGIN, y + 88, { size: 36, room, align: 'right', rtl: true })
    if (dish.sizes.length > 0)
      line(canvas, dish.sizes.map((s) => s.name).join(' / '), MARGIN, y + 84, {
        size: 26,
        room: room * 0.5,
      })
    y += ROW
  }
  line(canvas, menu.brandName, middle, height - 36, { size: 28, room, align: 'center' })
}
