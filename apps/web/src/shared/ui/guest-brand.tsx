import type { GuestBrand } from '@mubinflow/contracts'
import { brandStyle } from '@mubinflow/core'
import type { ReactNode } from 'react'
import { fileUrl } from '../api/client.ts'

/**
 * A page a guest opens, in the restaurant's colour and with its logo. The colour is darkened where text would not be
 * readable with it.
 */
export function BrandArea({ brand, children }: { brand: GuestBrand | undefined; children: ReactNode }) {
  return (
    // "contents": the area only passes the colours on, and changes nothing about the layout around it.
    <div className="contents" style={brandStyle(brand?.color)}>
      {brand?.logoFileId && (
        <img src={fileUrl(brand.logoFileId, 160)} alt="" className="mx-auto size-20 object-contain" />
      )}
      {children}
    </div>
  )
}
