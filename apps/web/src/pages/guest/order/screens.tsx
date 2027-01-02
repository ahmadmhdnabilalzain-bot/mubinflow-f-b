/**
 * What is not needed to read the menu is a file of its own, so that the menu shows sooner on a slow line. Once it does,
 * the rest is fetched behind it, so that a tap never waits and a dropped line finds everything already here.
 */
import { type ComponentType, lazy, Suspense } from 'react'

const files = {
  bill: () => import('./bill.tsx'),
  checkout: () => import('./checkout.tsx'),
  item: () => import('./item-sheet.tsx'),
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

/** Screens with an address of their own: a phone fetches one only when it is sent there. */
export const Receipt = later(async () => (await import('./receipt.tsx')).Receipt)
export const BillPage = later(async () => (await import('./bill-page.tsx')).BillPage)
export const PayLinkPage = later(async () => (await import('./pay-link.tsx')).PayLinkPage)
export const KioskPay = later(async () => (await import('./kiosk-pay.tsx')).KioskPay)

export const Bill = later(async () => (await files.bill()).Bill)
export const Pay = later(async () => (await files.bill()).Pay)
export const Cart = later(async () => (await files.checkout()).Cart)
export const ItemSheet = later(async () => (await files.item()).ItemSheet)

export const fetchScreens = () => {
  for (const load of Object.values(files)) patiently<unknown>(load)
}
