import type { GuestShopInfo } from '@mubinflow/contracts'
import { useText } from './text.ts'

export type LegalPage = 'terms' | 'returns'

/** Who is selling, and the way to the owner's terms and return rules. The law wants both on an online shop. */
export function SellerFooter({ shop, branch }: { shop: GuestShopInfo; branch: string }) {
  const x = useText()
  const pages: LegalPage[] = ['terms', 'returns']
  return (
    <footer className="grid gap-2 border-t border-line pt-3 pb-4 text-sm text-ink-soft">
      <p>
        <bdi>{shop.legalName}</bdi>
        {shop.tradeLicenceNo && <> · {x.t('seller.licence', { number: shop.tradeLicenceNo })}</>}
        {(shop.address || shop.addressAr) && (
          <> · {x.name({ name: shop.address ?? '', nameAr: shop.addressAr })}</>
        )}
        {shop.phone && (
          <>
            {' · '}
            <bdi dir="ltr">{shop.phone}</bdi>
          </>
        )}
        {shop.email && (
          <>
            {' · '}
            <bdi dir="ltr">{shop.email}</bdi>
          </>
        )}
      </p>
      <p className="flex gap-4">
        {pages.map((page) => (
          <a
            key={page}
            className="inline-flex min-h-12 items-center underline"
            href={`/order/${branch}/${page}`}
          >
            {x.t(`seller.${page}`)}
          </a>
        ))}
      </p>
    </footer>
  )
}
