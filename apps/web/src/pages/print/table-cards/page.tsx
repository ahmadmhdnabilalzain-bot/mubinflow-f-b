import { catalogApi, floorApi, guestOrderingApi, type QrCard, type TableCards } from '@mubinflow/contracts'
import { ArrowLeft, Printer } from 'lucide-react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useSession } from '@/entities/session'
import { CardWarning } from '@/features/ordering/card-warning.tsx'
import { fileUrl, useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import ar from '@/shared/i18n/locales/floor/ar.json'
import en from '@/shared/i18n/locales/floor/en.json'
import { cx } from '@/shared/lib/cx'
import { qrDrawing } from '@/shared/lib/qr.ts'
import { Button, ChipGroup, EmptyState, QueryView, SelectField } from '@/shared/ui'

/** Card sizes on A4. Millimetres; the gap between cards holds the cut marks. */
const SIZES = {
  large: { width: 90, height: 132, columns: 2, rows: 2, code: 62 },
  medium: { width: 90, height: 86, columns: 2, rows: 3, code: 46 },
  small: { width: 90, height: 50, columns: 2, rows: 5, code: 40 },
} as const
type Size = keyof typeof SIZES

export default function TableCardsPage() {
  const t = useT('floor')
  const cards = useApi(floorApi.qrCards)
  // What each card may say follows the switches, so nothing is printed before they are known.
  const offers = useApi(guestOrderingApi.tableCards)
  const printed = useAction(guestOrderingApi.tableCardsPrinted, {
    refreshes: [guestOrderingApi.tableCards],
  })
  const print = (chosen: readonly QrCard[]) => {
    window.print()
    printed.mutate({ body: { tableIds: chosen.map((c) => c.tableId) } })
  }
  const [params] = useSearchParams()
  const [size, setSize] = useState<Size>('medium')
  const [picked, setPicked] = useState<string[] | null>(() =>
    params.get('table') ? [params.get('table') as string] : null,
  )
  return (
    <main className="text-black">
      <style>{'@page { size: A4; margin: 0 }'}</style>
      <QueryView query={cards}>
        {(all) => {
          const chosen = all.filter((c) => !picked || picked.includes(c.tableId))
          return (
            <>
              <div data-no-print className="mx-auto grid max-w-3xl gap-4 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h1 className="text-2xl font-semibold">{t('print.title')}</h1>
                  <Link to="/floor" className="inline-flex min-h-11 items-center gap-2 underline">
                    <ArrowLeft className="size-4 rtl:-scale-x-100" aria-hidden />
                    {t('title')}
                  </Link>
                </div>
                <p className="text-ink-soft">{t('print.help')}</p>
                <CardWarning />
                <div className="flex flex-wrap items-end gap-3">
                  <SelectField
                    label={t('print.size')}
                    value={size}
                    onChange={(e) => setSize(e.target.value as Size)}
                    options={Object.keys(SIZES).map((key) => ({ value: key, label: t(`print.size.${key}`) }))}
                  />
                  <Button variant="secondary" onClick={() => setPicked(null)}>
                    {t('print.all')}
                  </Button>
                  <Button variant="secondary" onClick={() => setPicked([])}>
                    {t('print.nothing')}
                  </Button>
                  <Button
                    size="lg"
                    disabled={chosen.length === 0 || !offers.data}
                    icon={<Printer className="size-5" aria-hidden />}
                    onClick={() => print(chosen)}
                  >
                    {t('print.button', { count: chosen.length })}
                  </Button>
                </div>
                <ChipGroup
                  label={t('print.tables')}
                  value={chosen.map((c) => c.tableId)}
                  onChange={setPicked}
                  options={all.map((c) => ({ value: c.tableId, label: c.name }))}
                />
              </div>
              {all.length === 0 ? (
                <EmptyState title={t('print.empty')} body={t('setup.intro')} />
              ) : (
                offers.data && <Sheets cards={chosen} size={size} offers={offers.data} />
              )}
            </>
          )
        }}
      </QueryView>
    </main>
  )
}

/** The same table on the venue's own computer, for a guest with its Wi-Fi and no internet. */
const onVenueWifi = (venueUrl: string, url: string) => venueUrl.replace(/\/$/, '') + new URL(url).pathname

function NoInternet({ url, small }: { url: string; small: boolean }) {
  const { size, path } = qrDrawing(url)
  const width = small ? '16mm' : '22mm'
  return (
    <div data-venue-code className={cx('flex items-center gap-[2mm]', small && 'order-3')}>
      <svg
        viewBox={`0 0 ${size} ${size}`}
        role="img"
        aria-label={url}
        shapeRendering="crispEdges"
        style={{ width, height: width }}
      >
        <rect width={size} height={size} fill="#fff" />
        <path d={path} fill="#000" />
      </svg>
      {!small && (
        <div className="text-[7.5pt] text-start">
          <p lang="en" dir="ltr">
            {en['card.no_internet']}
          </p>
          <p lang="ar" dir="rtl">
            {ar['card.no_internet']}
          </p>
        </div>
      )}
    </div>
  )
}

function Sheets({ cards, size, offers }: { cards: QrCard[]; size: Size; offers: TableCards }) {
  const t = useT('floor')
  const layout = SIZES[size]
  const perSheet = layout.columns * layout.rows
  const sheets = Array.from({ length: Math.ceil(cards.length / perSheet) }, (_, i) =>
    cards.slice(i * perSheet, (i + 1) * perSheet),
  )
  return (
    // A preview on screen; on paper the sheets are exactly A4.
    <section
      aria-label={t('print.preview')}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable with the keyboard
      tabIndex={0}
      className="overflow-x-auto pb-6 print:overflow-visible print:pb-0"
    >
      {sheets.map((sheet) => (
        <div
          key={sheet[0]?.tableId}
          // On a phone the whole sheet is shown small; paper is never scaled.
          className="mx-auto mb-4 grid content-center justify-center border border-line bg-white max-sm:[zoom:0.45] print:[zoom:1] print:m-0 print:break-after-page print:border-0 print:last:break-after-auto"
          style={{
            width: '210mm',
            height: '296mm',
            gridTemplateColumns: `repeat(${layout.columns}, ${layout.width}mm)`,
            gridAutoRows: `${layout.height}mm`,
            gap: '6mm',
          }}
        >
          {sheet.map((card) => (
            <TableCard
              key={card.tableId}
              card={card}
              size={size}
              says={words(offers.cards.find((o) => o.tableId === card.tableId))}
            />
          ))}
        </div>
      ))}
    </section>
  )
}

/** The sentence of a card: no more than a phone at that table can do. */
const words = (offer: { order: boolean; pay: boolean } | undefined) =>
  offer?.order ? (offer.pay ? 'card.say' : 'card.say_order') : offer?.pay ? 'card.say_bill' : 'card.say_menu'
type Words = ReturnType<typeof words>

const fill = (text: string, name: string) => text.replace('{name}', name)

function CutMarks() {
  const corner = 'absolute size-[2.5mm] border-black'
  return (
    <span aria-hidden data-cut-marks>
      <span className={cx(corner, '-start-[2.75mm] -top-[2.75mm] border-e border-b')} />
      <span className={cx(corner, '-end-[2.75mm] -top-[2.75mm] border-s border-b')} />
      <span className={cx(corner, '-start-[2.75mm] -bottom-[2.75mm] border-e border-t')} />
      <span className={cx(corner, '-end-[2.75mm] -bottom-[2.75mm] border-s border-t')} />
    </span>
  )
}

/** One card, always in both languages: the guest decides which one to read. */
function TableCard({ card, size, says }: { card: QrCard; size: Size; says: Words }) {
  const { me, branch, can } = useSession()
  const guests = useApi(guestOrderingApi.getSettings, { enabled: can('ordering.setup') })
  const venueUrl = guests.data?.venueUrl
  // A company can run several brands: the card carries the one whose menu a phone at this table will see.
  const menu = useApi(catalogApi.sellableMenu, { query: { channel: 'table_qr' } })
  const brand = me.brands.find((b) => b.id === menu.data?.menus[0]?.brandId) ?? me.brands[0]
  const name = brand?.name ?? branch.name
  const nameAr = brand?.nameAr ?? null
  const { size: modules, path } = qrDrawing(card.url)
  const code = SIZES[size].code
  const small = size === 'small'
  return (
    <article
      data-card={card.name}
      className={cx(
        'relative flex items-center justify-center gap-[2mm] p-[3mm] text-center leading-tight',
        small ? 'flex-row' : 'flex-col',
      )}
    >
      <CutMarks />
      {/* The brand's colour, as a band: the words and the code stay black on white, so any phone reads them. */}
      {brand?.color && (
        <span
          data-brand-band
          aria-hidden
          className="absolute inset-x-0 top-0 h-[2.5mm] [print-color-adjust:exact]"
          style={{ backgroundColor: brand.color }}
        />
      )}
      <div className={cx('grid justify-items-center gap-[1mm]', small && 'order-2 flex-1')}>
        {brand?.logoFileId && (
          <img
            src={fileUrl(brand.logoFileId, 320)}
            alt=""
            className={cx('object-contain', small ? 'h-[9mm] max-w-[30mm]' : 'h-[14mm] max-w-[60mm]')}
          />
        )}
        <p className={cx('font-bold', small ? 'text-[11pt]' : 'text-[16pt]')} dir="auto">
          {name}
        </p>
        {nameAr && (
          <p className="font-semibold text-[11pt]" dir="rtl" lang="ar">
            {nameAr}
          </p>
        )}
        <p className={cx('font-semibold', small ? 'text-[10pt]' : 'text-[13pt]')}>
          <span lang="en" dir="ltr">
            {fill(en[`card.${card.kind}`], card.name)}
          </span>
          {' · '}
          <span lang="ar" dir="rtl">
            {fill(ar[`card.${card.kind}`], card.name)}
          </span>
        </p>
        {small && <Say says={says} />}
      </div>
      <svg
        viewBox={`0 0 ${modules} ${modules}`}
        role="img"
        aria-label={card.url}
        shapeRendering="crispEdges"
        style={{ width: `${code}mm`, height: `${code}mm` }}
        className={cx('shrink-0', small && 'order-1')}
      >
        <rect width={modules} height={modules} fill="#fff" />
        <path d={path} fill="#000" />
      </svg>
      {!small && <Say says={says} large={size === 'large'} />}
      {venueUrl && <NoInternet url={onVenueWifi(venueUrl, card.url)} small={small} />}
    </article>
  )
}

function Say({ says, large = false }: { says: Words; large?: boolean }) {
  return (
    <div className={large ? 'text-[12pt]' : 'text-[8.5pt]'}>
      <p lang="en" dir="ltr">
        {en[says]}
      </p>
      <p lang="ar" dir="rtl">
        {ar[says]}
      </p>
    </div>
  )
}
