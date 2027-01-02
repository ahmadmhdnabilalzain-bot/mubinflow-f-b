import type { GuestShopInfo } from '@mubinflow/contracts'
import { useEffect, useState } from 'react'
import { api } from './api.ts'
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

/** The page a footer link opens, in the words the owner wrote. */
export function Legal({ branch, brand, page }: { branch: string; brand: string | null; page: LegalPage }) {
  const x = useText()
  const [shop, setShop] = useState<GuestShopInfo | null>(null)
  const [missing, setMissing] = useState(false)
  useEffect(() => {
    api.shopInfo(branch, brand).then(setShop, () => setMissing(true))
  }, [branch, brand])
  if (missing) return <p className="py-8 text-center">{x.t('shop.none')}</p>
  if (!shop) return null
  const { notice } = shop
  const en = page === 'terms' ? notice.termsEn : notice.returnsEn
  const ar = page === 'terms' ? notice.termsAr : notice.returnsAr
  const words = x.lang === 'ar' ? ar || en : en || ar
  return (
    <main className="grid gap-4 py-4">
      <a className="inline-flex min-h-12 items-center underline" href={`/order/${branch}`}>
        {x.t('seller.back')}
      </a>
      <h1 className="text-2xl font-bold">{x.t(`seller.${page}`)}</h1>
      <p className="whitespace-pre-line" dir="auto">
        {words || x.t('seller.not_written')}
      </p>
      <SellerFooter shop={shop} branch={branch} />
    </main>
  )
}
