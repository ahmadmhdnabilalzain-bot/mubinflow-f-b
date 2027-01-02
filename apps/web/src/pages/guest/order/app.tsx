import type {
  Allergen,
  GuestItem,
  GuestMenu,
  GuestShopInfo,
  GuestState,
  GuestVisit,
} from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { signedInGuest } from '@/entities/guest-visit/prefill'
import { keepOpenable, nameTheApp } from '@/shared/lib/guest-app'
import { api, Refused } from './api.ts'
import { AppBar } from './app-bar.tsx'
import { inBasket, lineOf, oneLess, oneMore } from './basket.ts'
import { Brand, useBrand } from './brand.tsx'
import { type Chosen, cartLines, notArrived } from './cart.ts'
import { payable } from './charges.ts'
import { least, quickLine } from './choices.ts'
import { NOTHING, verdict, type Wants } from './filter.ts'
import { fixedWords } from './fixed-words.ts'
import { GuideChoice, GuideContext, useGuideChoice } from './guide.tsx'
import { Known } from './known.tsx'
import { Large, largeAgain } from './large.tsx'
import { type LegalPage, SellerFooter } from './legal.tsx'
import { Menu, picture } from './menu.tsx'
import { MenuFilter } from './menu-filter.tsx'
import { MyAllergies } from './my-allergies.tsx'
import { OfflineMenu, rememberMenu, seenMenu, useOnline } from './offline.tsx'
import {
  Bill,
  BillPage,
  Cart,
  fetchScreens,
  ItemSheet,
  KioskPay,
  Legal,
  Pay,
  PayLinkPage,
  Rate,
  ReadAloud,
  Receipt,
} from './screens.tsx'
import { spoken } from './spoken.ts'
import {
  firstLanguage,
  hasTexts,
  type Lang,
  loadTexts,
  problemText,
  TextContext,
  tools,
  useText,
} from './text.ts'
import { ToldAllergies } from './told-allergies.tsx'
import { translateMenu } from './translate.ts'
import { Button, cx, Field, Note, Problem } from './ui.tsx'
import { Usual } from './usual.tsx'

const ChildrenMenu = lazy(() => import('./children-menu.tsx'))

/** What each further menu language calls itself. Written out so that the guest's page ships no schema code. */
const MENU_LANGUAGE_NAMES: Record<string, string> = {
  ru: 'Русский',
  hi: 'हिन्दी',
  ur: 'اردو',
  tl: 'Tagalog',
  zh: '中文',
}

type Route =
  | { place: 'table'; code: string }
  | { place: 'shop'; branch: string; page?: LegalPage }
  | { place: 'kiosk' }
  | { place: 'receipt'; token: string }
  | { place: 'bill'; token: string }
  | { place: 'pay'; token: string }

function routeOf(path: string): Route {
  const [, area = '', rest = '', page = ''] = path.split('/')
  if (area === 'order') {
    return { place: 'shop', branch: rest, ...(page === 'terms' || page === 'returns' ? { page } : {}) }
  }
  if (area === 'kiosk') return { place: 'kiosk' }
  if (area === 'receipt') return { place: 'receipt', token: rest }
  if (area === 'bill') return { place: 'bill', token: rest }
  if (area === 'pay') return { place: 'pay', token: rest }
  return { place: 'table', code: rest }
}

export function App() {
  const [chosen, setLang] = useState<Lang>(firstLanguage)
  // A further language of the menu: the names change, and the page around them is English.
  const [menuLang, setMenuLang] = useState(() => localStorage.getItem('mf.menu.lang') ?? '')
  const [offered, setOffered] = useState<string[]>([])
  const speaking = offered.includes(menuLang) ? menuLang : ''
  const lang: Lang = speaking ? 'en' : chosen
  // The page is there, unseen, while its texts come: what it asks the server for is then not kept waiting.
  const [loadedTexts, setLoadedTexts] = useState(0)
  useEffect(() => {
    if (!hasTexts(lang)) loadTexts(lang).then(() => setLoadedTexts((n) => n + 1))
  }, [lang])
  const ready = hasTexts(lang)
  // biome-ignore lint/correctness/useExhaustiveDependencies: tools() reads the texts, which come after the first render
  const x = useMemo(() => tools(lang, fixedWords(speaking)), [lang, speaking, loadedTexts])
  const route = useMemo(() => routeOf(location.pathname), [])
  useEffect(() => {
    document.documentElement.lang = lang
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr'
    if (route.place === 'kiosk') document.documentElement.dataset.kiosk = ''
  }, [lang, route])
  const other = lang === 'ar' ? 'en' : 'ar'
  const change = async () => {
    await loadTexts(other)
    localStorage.setItem('mf.lang', other)
    localStorage.removeItem('mf.menu.lang')
    setMenuLang('')
    setLang(other)
  }
  const speak = (next: string) => {
    localStorage.setItem('mf.menu.lang', next)
    setMenuLang(next)
  }
  return (
    <TextContext.Provider value={x}>
      <div
        hidden={!ready}
        className={cx('mx-auto w-full px-3 pb-28', route.place === 'kiosk' ? 'max-w-4xl' : 'max-w-2xl')}
      >
        <div className="flex items-center justify-end gap-2 pt-2 print:hidden">
          {offered.length > 0 && (
            <select
              aria-label={x.t('menu_language')}
              value={speaking}
              onChange={(e) => speak(e.target.value)}
              className="min-h-11 rounded-control border border-line bg-surface px-2"
            >
              <option value="">{x.t('menu_language')}</option>
              {offered.map((code) => (
                <option key={code} value={code} lang={code}>
                  {MENU_LANGUAGE_NAMES[code]}
                </option>
              ))}
            </select>
          )}
          <Large />
          <Button look="quiet" lang={other} onClick={change}>
            {x.t('language')}
          </Button>
        </div>
        <main>
          {route.place === 'receipt' ? (
            <Receipt token={route.token} />
          ) : route.place === 'shop' && route.page ? (
            <Legal branch={route.branch} brand={brandOf(route)} page={route.page} />
          ) : route.place === 'bill' ? (
            <BillPage token={route.token} />
          ) : route.place === 'pay' ? (
            <PayLinkPage token={route.token} />
          ) : (
            <Ordering route={route} menuLang={speaking} onLanguages={setOffered} />
          )}
        </main>
      </div>
    </TextContext.Provider>
  )
}

type Place = Exclude<Route, { place: 'receipt' | 'bill' | 'pay' }>

/**
 * The brand whose page this is, of a kitchen that runs several. Kept for the visit, so that coming back from paying
 * shows the same brand again.
 */
function brandOf(route: Place): string | null {
  if (route.place !== 'shop') return null
  const key = `mf.brand.${route.branch}`
  const named = new URLSearchParams(location.search).get('brand')
  if (named !== null) sessionStorage.setItem(key, named)
  return sessionStorage.getItem(key)
}
const VISIT_KEY = 'mf.guest.visit'

const startVisit = (route: Place) =>
  route.place === 'table'
    ? api.scan(route.code)
    : route.place === 'shop'
      ? api.shopStart(route.branch, new URLSearchParams(location.search).get('k'))
      : api.kioskStart()

interface Loaded {
  visit: GuestVisit
  menu: GuestMenu
  state: GuestState
  /** Shown from the cloud's copy while the venue is away. */
  away: boolean
}

/** Keeps the visit of this phone: scans once, comes back to it, and asks every few seconds what changed. */
function useVisit(route: Place) {
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [error, setError] = useState<unknown>(null)

  const open = useCallback(
    async (fresh: boolean): Promise<void> => {
      setError(null)
      const path = location.pathname
      try {
        const saved = JSON.parse(localStorage.getItem(VISIT_KEY) ?? 'null') as {
          path: string
          visit: GuestVisit
        } | null
        // A link that says who they are starts afresh, whatever was open on this phone before.
        const key = new URLSearchParams(location.search).has('k')
        let visit = !fresh && !key && saved?.path === path ? saved.visit : null
        const again = visit !== null
        if (!visit) {
          visit = await startVisit(route)
          localStorage.setItem(VISIT_KEY, JSON.stringify({ path, visit }))
          // Out of the address, so that it is not passed on with a screenshot or a share.
          if (key) history.replaceState(null, '', path)
        }
        try {
          const [menu, state] = await Promise.all([api.menu(brandOf(route)), api.state()])
          setLoaded({ visit, menu: menu.data, state: state.data, away: menu.copy || state.copy })
          if (route.place !== 'kiosk') rememberMenu(visit, menu.data)
        } catch (e) {
          // The saved visit ran out: start again, once.
          if (again && e instanceof Refused && e.status === 401) return open(true)
          throw e
        }
      } catch (e) {
        setError(e)
      }
    },
    [route],
  )

  const refresh = useCallback(async () => {
    try {
      const [state, menu] = await Promise.all([api.state(), api.menu(brandOf(route))])
      setLoaded((now) => now && { ...now, state: state.data, menu: menu.data, away: state.copy })
    } catch (e) {
      if (e instanceof Refused && e.code === 'card_ended') setError(e)
      else if (e instanceof Refused && e.status === 401) {
        setLoaded((now) => now && { ...now, state: { ...now.state, visit: 'over' } })
      }
    }
  }, [route])

  useEffect(() => {
    open(false)
  }, [open])
  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) refresh()
    }, 6000)
    return () => clearInterval(timer)
  }, [refresh])

  return { loaded, error, refresh, restart: () => open(true) }
}

function Ordering({
  route,
  menuLang,
  onLanguages,
}: {
  route: Place
  menuLang: string
  onLanguages: (codes: string[]) => void
}) {
  const x = useText()
  useGuestApp(route, x.lang)
  const { loaded, error, refresh, restart } = useVisit(route)
  const [shop, setShop] = useState<GuestShopInfo | null>(null)
  const codes = Object.keys(loaded?.menu.translations ?? {}).join()
  useEffect(() => onLanguages(codes ? codes.split(',') : []), [codes, onLanguages])
  const [shopError, setShopError] = useState<unknown>(null)
  useEffect(() => {
    if (route.place === 'shop') api.shopInfo(route.branch, brandOf(route)).then(setShop, setShopError)
  }, [route])

  const problem = error ?? shopError
  const seen = problem && (problem as Refused).status === 0 && route.place !== 'kiosk' ? seenMenu() : null
  // No connection at all: what was here last, said to be that, and nothing to order with.
  if (seen) return <OfflineMenu seen={seen} />
  if (problem) {
    const kiosk = route.place === 'kiosk' && (problem as Refused).status === 401
    return (
      <div className="grid gap-3 py-8 text-center">
        <Problem>
          {kiosk
            ? x.t('kiosk.connect')
            : (problem as Refused).status === 404
              ? x.t(route.place === 'shop' ? 'shop.none' : 'scan.unknown')
              : problemText(x, problem)}
        </Problem>
        {kiosk ? (
          <a className="font-semibold text-brand underline" href="/device">
            {x.t('kiosk.pair')}
          </a>
        ) : (
          <Button onClick={() => location.reload()}>{x.t('again')}</Button>
        )}
      </div>
    )
  }
  if (!loaded || (route.place === 'shop' && !shop))
    return <p className="py-8 text-center">{x.t('loading')}</p>
  const menu = menuLang ? translateMenu(loaded.menu, menuLang) : loaded.menu
  return <Visit {...loaded} menu={menu} shop={shop} refresh={refresh} restart={restart} />
}

/** The shop is the venue's app: it names itself, and the pages open again without a connection. */
function useGuestApp(route: Place, lang: Lang) {
  useEffect(() => {
    if (route.place === 'shop') nameTheApp(route.branch, lang)
  }, [route, lang])
  useEffect(() => {
    if (route.place === 'kiosk') return
    // Once the page has loaded what it needs, so that all of it is kept.
    const timer = setTimeout(
      () => keepOpenable(route.place === 'shop' ? '/order/' : '/t/', import.meta.env.PROD),
      1500,
    )
    return () => clearTimeout(timer)
  }, [route])
}

const CART_KEY = 'mf.guest.cart'

function Visit({
  visit,
  menu,
  state,
  away,
  shop,
  refresh,
  restart,
}: Loaded & { shop: GuestShopInfo | null; refresh: () => Promise<void>; restart: () => Promise<void> }) {
  const x = useText()
  const kiosk = visit.place === 'kiosk'
  // The menu is on screen: now the rest, and the other language for a tap on it.
  useEffect(() => {
    fetchScreens()
    loadTexts(x.lang === 'ar' ? 'en' : 'ar')
  }, [x.lang])
  const online = useOnline()
  useBrand(shop?.brand ?? visit.brand)
  // A kiosk can bring everything within reach of somebody seated or short: the top half is left empty.
  const [low, setLow] = useState(false)
  const saved = `${CART_KEY}:${location.pathname}`
  const [cart, setCart] = useState<Chosen[]>(() => JSON.parse(sessionStorage.getItem(saved) ?? '[]'))
  // Where the guest only pays, the bill is what they came for.
  const [tab, setTab] = useState<'menu' | 'order'>(state.mode === 'pay_only' ? 'order' : 'menu')
  const [picked, setPicked] = useState<GuestItem | null>(null)
  // The line of the basket being changed, and whether the basket was open then.
  const [editing, setEditing] = useState<{ key: string; fromCart: boolean } | null>(null)
  const [sheet, setSheet] = useState<'cart' | 'pay' | null>(null)
  const [sent, setSent] = useState<{ orderNumber: number; waiting: boolean; payBy: string | null } | null>(
    null,
  )
  useEffect(() => sessionStorage.setItem(saved, JSON.stringify(cart)), [saved, cart])
  // What they told for this visit. Gone with the tab, and at a kiosk with the next person.
  const told = `mf.guest.allergies:${location.pathname}`
  const [mine, setMine] = useState<Allergen[]>(() => JSON.parse(sessionStorage.getItem(told) ?? '[]'))
  useEffect(() => sessionStorage.setItem(told, JSON.stringify(mine)), [told, mine])

  // What they left off the menu. Gone with the page, and at a kiosk with the next person.
  const [wants, setWants] = useState<Wants>(NOTHING)
  const [children, setChildren] = useState(false)
  // A guest signed in with this venue said their allergies once: the order carries them and the menu leaves those
  // dishes off. Never on a kiosk, which belongs to whoever stands at it.
  const branchId = visit.branchId
  useEffect(() => {
    if (visit.place === 'kiosk') return
    signedInGuest(branchId).then((guest) => {
      if (!guest?.allergies.length) return
      setMine((now) => (now.length ? now : guest.allergies))
      setWants((now) => (now.without.length ? now : { ...now, without: guest.allergies }))
    })
  }, [branchId, visit.place])

  const reset = useCallback(() => {
    setWants(NOTHING)
    largeAgain()
    setCart([])
    setMine([])
    setSent(null)
    setSheet(null)
    setPicked(null)
    setEditing(null)
    setTab('menu')
    setLow(false)
    restart()
  }, [restart])
  // A kiosk somebody walked away from starts over for the next person.
  // After ordering there is time to pay at the screen before it starts over.
  useIdle(kiosk, sent ? 120 : 90, reset)

  const closed = shop?.closed ?? null
  // Outside the shop's hours an order can still be placed for later.
  const canOrder =
    state.visit === 'open' &&
    state.mode !== 'look' &&
    state.mode !== 'pay_only' &&
    !state.blocked &&
    !away &&
    online &&
    (!closed || closed === 'hours')
  // Asked of the venue before anything is sent again: also after the page was loaded anew.
  const number = state.order?.orderNumber
  useEffect(() => {
    const left = notArrived(cart, state.taken ?? [])
    if (!left || number === undefined) return
    setCart(left)
    if (left.length === 0) {
      setSheet(null)
      setSent({ orderNumber: number, waiting: false, payBy: state.payBy })
      setTab('order')
    }
  }, [cart, number, state.taken, state.payBy])

  const guide = useGuideChoice(menu.guide)
  // Dishes that left the menu since they were chosen.
  const here = cart.filter((l) => menu.items.some((i) => i.id === l.input.menuItemId && !i.soldOut))
  const count = here.reduce((s, l) => s + l.input.qty / 1000, 0)

  const allergies = [...new Set([...(state.known?.allergies ?? []), ...mine])]
  const edit = (line: Chosen, fromCart: boolean) => {
    const item = menu.items.find((i) => i.id === line.input.menuItemId)
    if (!item) return
    setEditing({ key: line.key, fromCart })
    setSheet(null)
    setPicked(item)
  }
  const closeDish = () => {
    setPicked(null)
    if (editing?.fromCart) setSheet('cart')
    setEditing(null)
  }
  const change = (next: Chosen[]) => {
    setCart(next)
    setSent(null)
  }
  const basket = canOrder
    ? {
        qty: (item: GuestItem) => inBasket(here, item.id),
        add: (item: GuestItem) => {
          const line = quickLine(item, allergies)
          if (line) change([...here, { key: newId(), input: line }])
          else setPicked(item)
        },
        more: (item: GuestItem) => change(oneMore(here, item.id)),
        less: (item: GuestItem) => change(oneLess(here, item.id, least(item))),
        edit: (item: GuestItem) => {
          const line = lineOf(here, item.id)
          if (line) edit(line, false)
        },
      }
    : undefined

  if (kiosk && sent) {
    return (
      <div className="grid gap-4 py-16 text-center">
        <h1 className="text-2xl font-bold">{x.t('kiosk.thanks')}</h1>
        <p className="text-6xl font-bold num">{sent.orderNumber}</p>
        <p className="text-xl">{x.t(sent.payBy ? 'kiosk.pay_first' : 'kiosk.pay_counter')}</p>
        <KioskPay />
        <Button onClick={reset}>{x.t('kiosk.next')}</Button>
      </div>
    )
  }

  return (
    <GuideContext.Provider value={guide.amount}>
      {/* One column that may be narrower than what is in it, so that the row of sections scrolls and not the page. */}
      <div className={cx('grid grid-cols-1 gap-2', low && 'pt-[40vh]')}>
        {kiosk && (
          <Button look="quiet" aria-pressed={low} onClick={() => setLow(!low)}>
            {x.t(low ? 'kiosk.raise' : 'kiosk.lower')}
          </Button>
        )}
        {shop?.coverFileId && (
          <img
            src={picture(shop.coverFileId, 640)}
            alt=""
            className="aspect-[5/2] w-full rounded-card object-cover"
          />
        )}
        <header className="flex items-center gap-3">
          <Brand brand={shop?.brand ?? visit.brand} />
          <div className="min-w-0">
            {/* The shop says whose page this is: a brand has its own. */}
            <h1 className="text-2xl font-bold">{x.name(shop ?? visit)}</h1>
            <p className="text-ink-soft">
              {x.name({ name: visit.branchName, nameAr: visit.branchNameAr })}
              {visit.tableName && ` · ${x.t('table', { name: visit.tableName })}`}
            </p>
          </div>
        </header>
        <PaymentReturn onPaid={refresh} />
        {state.visit === 'over' && (
          <div className="grid gap-2">
            <Note>{x.t('over')}</Note>
            <Button wide onClick={() => restart()}>
              {x.t('over.again')}
            </Button>
          </div>
        )}
        {!online ? <Problem>{x.t('offline.now')}</Problem> : away && <Problem>{x.t('away')}</Problem>}
        {shop && <AppBar shop={shop} known={state.known} />}
        {closed && (
          <Problem>{x.t(`shop.${closed}`, { from: shop?.openFrom ?? '', to: shop?.openTo ?? '' })}</Problem>
        )}
        {kiosk && <Note>{x.t(state.counterFirst ? 'kiosk.counter_first' : 'kiosk.counter')}</Note>}
        {shop?.busy && !closed && <Note>{x.t('shop.busy', { count: shop.leadMinutes })}</Note>}
        {state.mode === 'look' && <Note>{x.t('look_only')}</Note>}
        {state.mode === 'pay_only' && state.visit === 'open' && <Note>{x.t('pay_only')}</Note>}
        {state.blocked === 'staff_opens' && <Note>{x.t('blocked.staff_opens')}</Note>}
        {state.blocked === 'paused' && <Note>{x.t('blocked.paused')}</Note>}
        {state.blocked === 'branch_paused' && <Note>{x.t('blocked.branch_paused')}</Note>}
        {state.blocked === 'daily_code' && <TableCode onDone={refresh} />}
        {state.payBy && state.order && (
          <div role="status" className="grid gap-2 rounded-control bg-warn-soft p-3">
            <p className="font-semibold">
              {x.t('pay_first.banner', { number: state.order.orderNumber, time: x.time(state.payBy) })}
            </p>
            {state.canPayOnline && (
              <Button wide onClick={() => setSheet('pay')}>
                {x.t('pay.open')}
              </Button>
            )}
          </div>
        )}
        {state.notPaid && <Problem>{x.t('pay_first.gone')}</Problem>}
        {sent && !sent.payBy && (
          <div role="status" className="rounded-control bg-brand-soft p-3 font-semibold">
            {x.t(sent.waiting ? 'sent.waiting' : 'sent.done', { number: sent.orderNumber })}
          </div>
        )}
        {!kiosk && (
          <Rate
            ask={state.canRate}
            onSend={async (answer) => {
              const said = await api.rate(answer)
              await refresh()
              return said
            }}
          />
        )}
        {!kiosk && state.visit === 'open' && <Known state={state} onDone={refresh} />}
        {(canOrder || state.order) && <MyAllergies mine={mine} onChange={setMine} />}
        <ToldAllergies mine={mine} orderNumber={state.order?.orderNumber ?? null} online={online} />

        {canOrder && tab === 'menu' && state.known && (
          <Usual
            menu={menu}
            known={state.known}
            onPick={setPicked}
            onRepeat={(lines) => {
              setCart([...here, ...lines.map((input) => ({ key: newId(), input }))])
              setSent(null)
              setSheet('cart')
            }}
          />
        )}

        {tab === 'menu' && (
          <>
            {state.charges.serviceChargeBp > 0 && (
              <p className="text-sm font-medium">
                {x.t('charge.service_note', { percent: state.charges.serviceChargeBp / 100 })}
              </p>
            )}
            {state.charges.municipalityFeeBp > 0 && (
              <p className="text-sm font-medium">
                {x.t(
                  state.charges.priceBasis === 'all_inclusive'
                    ? 'charge.municipality_note_included'
                    : 'charge.municipality_note_added',
                  { percent: state.charges.municipalityFeeBp / 100 },
                )}
              </p>
            )}
            {!!state.minimumChargeFils && (
              <p className="text-sm font-medium">
                {x.t('charge.minimum', { amount: x.money(state.minimumChargeFils) })}
              </p>
            )}
          </>
        )}

        {!kiosk && (
          <div className="grid grid-cols-2 gap-1 rounded-control bg-sunken p-1">
            {(['menu', 'order'] as const).map((name) => (
              <button
                key={name}
                type="button"
                aria-pressed={tab === name}
                onClick={() => setTab(name)}
                className={cx(
                  'min-h-11 rounded-control font-semibold',
                  tab === name && 'bg-surface shadow-sm',
                )}
              >
                {x.t(name === 'menu' ? 'tab.menu' : visit.place === 'table' ? 'tab.table' : 'tab.order')}
              </button>
            ))}
          </div>
        )}
        {tab === 'menu' ? (
          <>
            {menu.items.some((i) => i.forChildren) && (
              <Button look={children ? 'secondary' : 'quiet'} onClick={() => setChildren(!children)}>
                {x.t(children ? 'children.all' : 'children.open')}
              </Button>
            )}
            {children ? (
              <Suspense>
                <ChildrenMenu items={menu.items.filter((i) => i.forChildren)} onPick={setPicked} />
              </Suspense>
            ) : (
              <>
                <MenuFilter items={menu.items} wants={wants} onChange={setWants} />
                <ReadAloud label={x.t('read.menu')} texts={() => menuAloud(x, menu, wants)} />
                {menu.guide && <GuideChoice rates={menu.guide} rate={guide.rate} choose={guide.choose} />}
                <Menu menu={menu} wants={wants} basket={basket} onPick={setPicked} />
              </>
            )}
            {shop && <SellerFooter shop={shop} branch={visit.branchId} />}
          </>
        ) : (
          <Bill state={state} canCall={visit.place === 'table' && !away} onPay={() => setSheet('pay')} />
        )}

        {canOrder && count > 0 && (
          <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface p-3">
            <div className="mx-auto max-w-2xl">
              <Button wide onClick={() => setSheet('cart')}>
                {x.t('cart.open', {
                  count,
                  amount: x.money(payable(cartLines(menu, here), state.charges, 0)),
                })}
              </Button>
            </div>
          </div>
        )}
        {picked && (
          <ItemSheet
            menu={menu}
            item={picked}
            allergies={allergies}
            canOrder={canOrder}
            line={here.find((l) => l.key === editing?.key)?.input}
            onClose={closeDish}
            onAdd={(input) => {
              change(
                editing
                  ? here.map((l) => (l.key === editing.key ? { ...l, input } : l))
                  : [...here, { key: newId(), input }],
              )
              closeDish()
            }}
          />
        )}
        {sheet === 'cart' && (
          <Cart
            menu={menu}
            cart={here}
            state={state}
            shop={shop}
            kiosk={kiosk}
            allergies={mine}
            onChange={(next) => {
              setCart(next)
              if (next.length === 0) setSheet(null)
            }}
            onEdit={(line) => edit(line, true)}
            onClose={() => setSheet(null)}
            onPartly={refresh}
            onStale={refresh}
            onSent={async (result) => {
              setCart([])
              setSheet(null)
              setSent(result)
              setTab('order')
              scrollTo(0, 0)
              await refresh()
              // Nothing is made before the money, so the next step is shown without being asked for.
              if (result.payBy && !kiosk) setSheet('pay')
            }}
          />
        )}
        {sheet === 'pay' && <Pay state={state} onClose={() => setSheet(null)} />}
      </div>
    </GuideContext.Provider>
  )
}

function useIdle(active: boolean, seconds: number, onIdle: () => void) {
  useEffect(() => {
    if (!active) return
    let timer = setTimeout(onIdle, seconds * 1000)
    const again = () => {
      clearTimeout(timer)
      timer = setTimeout(onIdle, seconds * 1000)
    }
    const events = ['pointerdown', 'keydown', 'scroll'] as const
    for (const name of events) addEventListener(name, again, { passive: true })
    return () => {
      clearTimeout(timer)
      for (const name of events) removeEventListener(name, again)
    }
  }, [active, seconds, onIdle])
}

/** The code on the card on the table, when the owner switched that check on. */
function TableCode({ onDone }: { onDone: () => Promise<void> }) {
  const x = useText()
  const [code, setCode] = useState('')
  const [message, setMessage] = useState('')
  const check = async () => {
    try {
      const { ok } = await api.tableCode(code)
      setMessage(ok ? '' : x.t('code.wrong'))
      if (ok) await onDone()
    } catch (e) {
      setMessage(problemText(x, e))
    }
  }
  return (
    <div className="grid gap-2 rounded-card border border-line bg-surface p-3">
      <Field
        label={x.t('code.label')}
        inputMode="numeric"
        ltr
        maxLength={4}
        value={code}
        onChange={setCode}
      />
      <Button disabled={code.length !== 4} onClick={check}>
        {x.t('code.confirm')}
      </Button>
      <Problem>{message}</Problem>
    </div>
  )
}

/** Back from the gateway's page. Coming back proves nothing, so the server is asked until it knows. */
function PaymentReturn({ onPaid }: { onPaid: () => Promise<void> }) {
  const x = useText()
  const [query] = useState(() => new URLSearchParams(location.search))
  const id = query.get('payment')
  const cancelled = query.has('cancelled')
  const [payment, setPayment] = useState<Awaited<ReturnType<typeof api.payment>> | null>(null)
  useEffect(() => {
    if (!id) return
    let timer: ReturnType<typeof setTimeout>
    let stopped = false
    const ask = async () => {
      const next = await api.payment(id).catch(() => null)
      if (stopped) return
      if (next) setPayment(next)
      // Somebody who went back without paying is not waited for.
      if (!next || (next.state === 'waiting' && !cancelled)) timer = setTimeout(ask, 2000)
      else {
        history.replaceState(null, '', location.pathname)
        if (next.state === 'paid') onPaid()
      }
    }
    ask()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [id, cancelled, onPaid])
  if (!id) return null
  if (!payment) return <Note>{x.t('payment.checking')}</Note>
  const state = payment.returned
    ? 'returned'
    : payment.state === 'waiting' && cancelled
      ? 'cancelled'
      : payment.state
  return (
    <div role="status" className="grid gap-1 rounded-control bg-brand-soft p-3">
      <p className="font-semibold">
        {x.t(`payment.${state}`, { amount: x.money(payment.amountFils + payment.tipFils) })}
      </p>
      {payment.receiptToken && (
        <a
          className="font-semibold text-brand underline"
          href={`/receipt/${payment.receiptToken}`}
          target="_blank"
          rel="noreferrer"
        >
          {x.t('payment.receipt')}
        </a>
      )}
    </div>
  )
}

/** The menu as it is on the screen, section by section: what was left off it is not read either. */
function menuAloud(x: ReturnType<typeof useText>, menu: GuestMenu, wants: Wants): string[] {
  const items = new Map(menu.items.map((i) => [i.id, i]))
  return menu.sections.flatMap((section) => [
    x.name(section),
    ...section.itemIds.flatMap((id) => {
      const item = items.get(id)
      return item && verdict(item, items, wants) !== 'hide' ? [spoken(x, item, items)] : []
    }),
  ])
}
