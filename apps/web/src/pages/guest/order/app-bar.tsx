import type { GuestShopInfo, GuestState } from '@mubinflow/contracts'
import { useEffect, useState } from 'react'
import { currentSubscription, pushSupport, subscribePush } from '@/features/notices/push'
import { api } from './api.ts'
import { problemText, useText } from './text.ts'
import { Button, Problem, Sheet } from './ui.tsx'

interface InstallPrompt extends Event {
  prompt: () => Promise<void>
}

/** The browser's offer to install, kept until the guest taps for it. It is made once, early. */
let offered: InstallPrompt | null = null
const listeners = new Set<() => void>()
addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault()
  offered = event as InstallPrompt
  for (const listener of listeners) listener()
})

function useInstall() {
  const [, again] = useState(0)
  useEffect(() => {
    const listener = () => again((n) => n + 1)
    listeners.add(listener)
    return () => void listeners.delete(listener)
  }, [])
  const installed = matchMedia('(display-mode: standalone)').matches
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent)
  return {
    // An iPhone has no offer to keep: it is done by hand, from the share button.
    how: installed ? null : offered ? ('button' as const) : ios ? ('share' as const) : null,
    install: async () => {
      await offered?.prompt()
      offered = null
      again((n) => n + 1)
    },
  }
}

/** The venue's other pages, installing the app, and offers as notifications. */
export function AppBar({ shop, known }: { shop: GuestShopInfo; known: GuestState['known'] }) {
  const x = useText()
  const { how, install } = useInstall()
  const link = 'rounded-control border border-line bg-surface px-3 py-2 font-semibold text-brand'
  return (
    <div className="grid gap-2">
      <nav aria-label={x.t('app.pages')} className="flex flex-wrap items-center gap-2">
        {shop.app.bookingPath && (
          <a className={link} href={shop.app.bookingPath}>
            {x.t('app.book')}
          </a>
        )}
        {shop.app.joinPath && (
          <a className={link} href={shop.app.joinPath}>
            {x.t('app.card')}
          </a>
        )}
        {how === 'button' && (
          <Button look="quiet" onClick={install}>
            {x.t('app.install')}
          </Button>
        )}
      </nav>
      {how === 'share' && <p className="text-sm text-ink-soft">{x.t('app.install_ios')}</p>}
      {shop.app.offers && known && <Offers offers={shop.app.offers} />}
    </div>
  )
}

const ASKED = 'mf.guest.offers'

/** Notifications only after the guest read what they agree to and then told the browser yes. */
function Offers({ offers }: { offers: NonNullable<GuestShopInfo['app']['offers']> }) {
  const x = useText()
  const [on, setOn] = useState<boolean | null>(null)
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const support = pushSupport()
  useEffect(() => {
    currentSubscription()
      .then((found) => setOn(found !== null && localStorage.getItem(ASKED) === '1'))
      .catch(() => setOn(false))
  }, [])
  if (on === null || support === 'unsupported') return null
  if (support === 'ios_add_to_home') return <p className="text-sm text-ink-soft">{x.t('app.offers_ios')}</p>

  const run = async (work: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await work()
    } catch (e) {
      setError(e)
    }
    setBusy(false)
  }
  const start = () =>
    run(async () => {
      const subscription = await subscribePush(offers.publicKey)
      if (!subscription) return setAsking(false)
      await api.appOffers({ subscription, language: x.lang })
      localStorage.setItem(ASKED, '1')
      setOn(true)
      setAsking(false)
    })
  const stop = () =>
    run(async () => {
      const subscription = await currentSubscription()
      if (subscription) {
        await api.stopAppOffers({ endpoint: subscription.endpoint, language: x.lang })
        await subscription.unsubscribe()
      }
      localStorage.removeItem(ASKED)
      setOn(false)
    })

  return (
    <div className="grid gap-1">
      {on ? (
        <Button look="quiet" disabled={busy} onClick={stop}>
          {x.t('app.offers_stop')}
        </Button>
      ) : support === 'refused' ? (
        <p className="text-sm text-ink-soft">{x.t('app.offers_blocked')}</p>
      ) : (
        <Button look="quiet" onClick={() => setAsking(true)}>
          {x.t('app.offers_start')}
        </Button>
      )}
      <Problem>{error ? problemText(x, error) : null}</Problem>
      {asking && (
        <Sheet title={x.t('app.offers_start')} onClose={() => setAsking(false)}>
          <div className="grid gap-3">
            <p>{offers.wording[x.lang]}</p>
            <Button wide disabled={busy} onClick={start}>
              {x.t('app.offers_agree')}
            </Button>
          </div>
        </Sheet>
      )}
    </div>
  )
}
