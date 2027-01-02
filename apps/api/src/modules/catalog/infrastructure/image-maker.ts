import sharp from 'sharp'
import type { Services } from '../../../platform/services.ts'

/** A service that makes a picture of a dish from its words. */
export interface ImageMaker {
  make(dish: { name: string; description: string | null }): Promise<Buffer>
}

/** Stands in while no account exists: a card that says what it is, which nobody could take for a photo. */
const practice: ImageMaker = {
  make: async ({ name }) => {
    const text = name.replace(/[<>&"']/g, '').slice(0, 30)
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800">
      <rect width="800" height="800" fill="#d9d4c7"/>
      <circle cx="400" cy="360" r="230" fill="#f8f6f0"/>
      <text x="400" y="370" font-size="44" font-family="sans-serif" text-anchor="middle" fill="#33251f">${text}</text>
      <text x="400" y="700" font-size="48" font-family="sans-serif" text-anchor="middle" fill="#33251f">PRACTICE PICTURE</text>
    </svg>`
    return sharp(Buffer.from(svg)).jpeg().toBuffer()
  },
}

let connected: ImageMaker | null = null
export const setImageMaker = (maker: ImageMaker | null) => {
  connected = maker
}

/** Null on a live system without a real service. */
export const imageMaker = (services: Services): ImageMaker | null =>
  connected ?? (services.config.env === 'production' ? null : practice)
