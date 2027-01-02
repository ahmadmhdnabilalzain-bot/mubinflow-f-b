import sharp from 'sharp'

/** A plate, for a venue that has no logo yet. No letters: the server may have no font for its script. */
const PLATE = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><g fill="none" stroke="#fff" stroke-width="7"><circle cx="50" cy="50" r="42"/><circle cx="50" cy="50" r="22"/></g></svg>',
)

/**
 * A square icon in the venue's colour. The logo sits on a white plate inside the middle three quarters, which every
 * phone keeps when it cuts the icon into its own shape.
 */
export async function appIcon(size: number, color: string, logo: Buffer | null): Promise<Buffer> {
  const inner = Math.round(size * 0.52)
  const mark = await sharp(logo ?? PLATE, logo ? {} : { density: 600 })
    .resize({ width: inner, height: inner, fit: 'contain', background: '#00000000' })
    .png()
    .toBuffer()
  const plate = Math.round(size * 0.68)
  const back = logo
    ? [
        {
          input: Buffer.from(
            `<svg xmlns="http://www.w3.org/2000/svg" width="${plate}" height="${plate}"><rect width="${plate}" height="${plate}" rx="${plate / 5}" fill="#fff"/></svg>`,
          ),
        },
      ]
    : []
  return sharp({ create: { width: size, height: size, channels: 4, background: color } })
    .composite([...back, { input: mark }])
    .png()
    .toBuffer()
}
