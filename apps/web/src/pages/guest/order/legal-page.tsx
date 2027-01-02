import type { GuestShopInfo } from '@mubinflow/contracts'
import { useEffect, useState } from 'react'
import { api } from './api.ts'
import { type LegalPage, SellerFooter } from './legal.tsx'
import { useText } from './text.ts'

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
