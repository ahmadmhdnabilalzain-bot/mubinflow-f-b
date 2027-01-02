/**
 * What is not needed to read the menu is a file of its own, so that the menu shows sooner on a slow line. Once it does,
 * the rest is fetched behind it, so that a tap never waits and a dropped line finds everything already here.
 */
import { type ComponentType, lazy, Suspense } from 'react'

const files = {
  bill: () => import('./bill.tsx'),
  checkout: () => import('./checkout.tsx'),
  item: () => import('./item-sheet.tsx'),
  rate: () => import('./rate.tsx'),
  read: () => import('./read-aloud.tsx'),
}
/** Opened by a link or on a kiosk only: nobody reading the menu waits for these, or needs them behind it. */
const elsewhere = {
  receipt: () => import('./receipt.tsx'),
  billPage: () => import('./bill-page.tsx'),
  payLink: () => import('./pay-link.tsx'),
  legal: () => import('./legal-page.tsx'),
  kioskPay: () => import('./kiosk-pay.tsx'),
  fair: () => import('./fair-sheet.tsx'),
}

/** A line that drops is asked again: a screen that failed once would stay broken until the page was loaded anew. */
async function patiently<T>(load: () => Promise<T>): Promise<T> {
  for (;;) {
    try {
      return await load()
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 2000))
    }
  }
}

function later<P extends object>(load: () => Promise<ComponentType<P>>) {
  const Screen = lazy(async () => ({ default: await patiently(load) }))
  return (props: P) => (
    <Suspense fallback={null}>
      <Screen {...props} />
    </Suspense>
  )
}

export const Bill = later(async () => (await files.bill()).Bill)
export const Pay = later(async () => (await files.bill()).Pay)
export const Cart = later(async () => (await files.checkout()).Cart)
export const ItemSheet = later(async () => (await files.item()).ItemSheet)
export const FairSheet = later(async () => (await elsewhere.fair()).FairSheet)

export const ReadAloud = later(async () => (await files.read()).ReadAloud)
export const Rate = later(async () => (await files.rate()).Rate)
export const Receipt = later(async () => (await elsewhere.receipt()).Receipt)
export const BillPage = later(async () => (await elsewhere.billPage()).BillPage)
export const PayLinkPage = later(async () => (await elsewhere.payLink()).PayLinkPage)
export const Legal = later(async () => (await elsewhere.legal()).Legal)
export const KioskPay = later(async () => (await elsewhere.kioskPay()).KioskPay)

export const fetchScreens = () => {
  for (const load of Object.values(files)) patiently<unknown>(load)
}
