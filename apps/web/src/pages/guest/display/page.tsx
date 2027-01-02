import { type Display, devicesApi } from '@mubinflow/contracts'
import { useParams } from 'react-router'
import { TIP_PERCENTS, tipOf } from '@/features/devices/tip.ts'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import ar from '@/shared/i18n/locales/payments/ar.json'
import en from '@/shared/i18n/locales/payments/en.json'
import { Button, EmptyState, ErrorState, LinkButton, Loading, QrCode } from '@/shared/ui'

/** The screen facing the guest at a till: a second window on the till, or a screen of its own, paired as a device. */
export default function CustomerDisplayPage() {
  const { till } = useParams()
  return till ? <Screen till={till} /> : <Choose />
}

function NotPaired() {
  const t = useT('devices')
  return (
    <main className="grid min-h-dvh place-items-center p-6">
      <EmptyState
        title={t('display.pair')}
        action={<LinkButton to="/device">{t('display.pair_action')}</LinkButton>}
      />
    </main>
  )
}

function Choose() {
  const t = useT('devices')
  const tills = useApi(devicesApi.displayTills)
  if (tills.error?.status === 401) return <NotPaired />
  if (tills.error) return <ErrorState error={tills.error} onRetry={() => tills.refetch()} />
  if (!tills.data) return <Loading />
  return (
    <main className="mx-auto grid max-w-md gap-4 p-6">
      <h1 className="text-2xl font-semibold">{t('display.title')}</h1>
      {tills.data.length === 0 ? (
        <EmptyState title={t('display.none')} body={t('display.none_body')} />
      ) : (
        <>
          <p>{t('display.choose')}</p>
          {tills.data.map((d) => (
            <LinkButton key={d.id} size="lg" to={`/display/${d.id}`}>
              {d.name}
            </LinkButton>
          ))}
        </>
      )}
    </main>
  )
}

function Screen({ till }: { till: string }) {
  const shown = useApi(devicesApi.display, {
    params: { till },
    live: ['display'],
    // Also when a message was lost: a guest must not look at somebody else's order.
    every: 3_000,
  })
  if (shown.error?.status === 401) return <NotPaired />
  if (!shown.data) {
    return shown.error ? <ErrorState error={shown.error} onRetry={() => shown.refetch()} /> : <Loading />
  }
  return <Facing display={shown.data} />
}

/** Across the screen facing the guest while the cashier practises, so that nobody pays what is shown. */
function Practice() {
  const t = useT('devices')
  return (
    <p role="status" className="bg-warn px-6 py-4 text-center text-4xl font-bold text-white dark:text-black">
      {t('display.practice')}
    </p>
  )
}

/** One kind question in both languages, and "no thank you" as easy to press as the rest. */
function Tip({ display, venue }: { display: Display; venue: string }) {
  const { till = '' } = useParams()
  const format = useFormat()
  const choose = useAction(devicesApi.chooseTip, { refreshes: [devicesApi.display] })
  const say = (tipFils: number) => choose.mutate({ params: { till }, body: { tipFils } })
  return (
    <main className="grid min-h-dvh content-center justify-items-center gap-5 p-8 text-center">
      <h1 className="text-3xl font-semibold">{venue}</h1>
      <p lang="en" dir="ltr" className="text-3xl">
        {en['tip_prompt.question']}
      </p>
      <p lang="ar" dir="rtl" className="text-3xl">
        {ar['tip_prompt.question']}
      </p>
      {display.tipFils === undefined ? (
        <div className="grid w-full max-w-xl grid-cols-3 gap-3">
          {TIP_PERCENTS.map((percent) => (
            <Button key={percent} size="lg" onClick={() => say(tipOf(display.totalFils, percent))}>
              <span dir="ltr">
                {percent}% · <span className="num">{format.amount(tipOf(display.totalFils, percent))}</span>
              </span>
            </Button>
          ))}
          <Button className="col-span-3" size="lg" variant="secondary" onClick={() => say(0)}>
            <span lang="en">{en['tip_prompt.no']}</span> · <span lang="ar">{ar['tip_prompt.no']}</span>
          </Button>
        </div>
      ) : (
        <p role="status" className="text-4xl font-bold">
          <span lang="en">{en['tip_prompt.thanks']}</span> · <span lang="ar">{ar['tip_prompt.thanks']}</span>
        </p>
      )}
    </main>
  )
}

function Facing({ display }: { display: Display }) {
  const t = useT('devices')
  const localName = useLocalName()
  const format = useFormat()
  const venue = localName({ name: display.venueName, nameAr: display.venueNameAr })
  if (display.mode === 'idle' || display.mode === 'thanks') {
    return (
      <main className="grid min-h-dvh content-center justify-items-center gap-4 p-8 text-center">
        {display.practice && <Practice />}
        <h1 className="text-5xl font-semibold">{venue}</h1>
        <p className="text-3xl text-ink-soft">
          {display.mode === 'thanks' ? t('display.thanks') : t('display.welcome')}
        </p>
      </main>
    )
  }
  if (display.mode === 'tip' && !display.practice) return <Tip display={display} venue={venue} />
  if (display.mode === 'pay' && display.payUrl && !display.practice) {
    return (
      <main className="grid min-h-dvh content-center justify-items-center gap-5 p-8 text-center">
        <h1 className="text-3xl font-semibold">{venue}</h1>
        <p className="text-6xl font-semibold whitespace-nowrap num">{format.money(display.totalFils)}</p>
        <QrCode value={display.payUrl} className="w-full max-w-96" />
        <p className="text-3xl">{t('display.scan')}</p>
      </main>
    )
  }
  return (
    <main className="flex h-dvh flex-col">
      {display.practice && <Practice />}
      <h1 className="border-b border-line bg-surface px-6 py-4 text-2xl font-semibold">{venue}</h1>
      <ul aria-label={t('display.order')} className="min-h-0 flex-1 overflow-y-auto px-6 text-2xl">
        {display.lines.map((line, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: lines have no identity here
          <li key={i} className="flex items-baseline gap-4 border-b border-line py-3">
            <span className="num" dir="ltr">
              {line.soldBy === 'weight' ? `${line.qty / 1_000} g` : `${line.qty / 1_000} ×`}
            </span>
            <span className="min-w-0 flex-1">
              {localName(line)}
              {line.note && <span className="block text-lg text-ink-soft">{line.note}</span>}
            </span>
            <span className="num">{format.amount(line.amountFils)}</span>
          </li>
        ))}
      </ul>
      <p
        aria-live="polite"
        className="flex flex-wrap items-baseline justify-between gap-x-4 border-t border-line bg-surface px-6 py-5"
      >
        <span className="text-2xl sm:text-3xl">
          {display.mode === 'pay' ? t('display.pay') : t('display.total')}
        </span>
        <span className="text-5xl font-semibold whitespace-nowrap num sm:text-6xl">
          {format.money(display.totalFils)}
        </span>
      </p>
    </main>
  )
}
