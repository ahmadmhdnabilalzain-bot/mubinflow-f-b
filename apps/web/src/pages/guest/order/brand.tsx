import type { GuestBrand } from '@mubinflow/contracts'
import { brandStyle } from '@mubinflow/core'
import { useEffect } from 'react'
import { picture } from './menu.tsx'

/** Paints the whole page, sheets included, in the restaurant's colour, darkened where text would not read. */
export function useBrand(brand: GuestBrand | undefined) {
  const color = brand?.color
  useEffect(() => {
    const style = brandStyle(color)
    const root = document.documentElement.style
    for (const [name, value] of Object.entries(style)) root.setProperty(name, value)
    const bar = document.querySelector('meta[name="theme-color"]')
    if (style['--c-brand']) bar?.setAttribute('content', style['--c-brand'])
  }, [color])
}

/** The logo beside the name. The name is written next to it, so it says nothing of its own. */
export function Brand({ brand }: { brand: GuestBrand | undefined }) {
  return brand?.logoFileId ? (
    <img
      src={picture(brand.logoFileId, 160)}
      alt=""
      className="size-14 shrink-0 rounded-control object-contain"
    />
  ) : null
}
