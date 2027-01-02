import { devicesApi, type MenuBoardItem, type MenuBoardView } from '@mubinflow/contracts'
import { formatAed } from '@mubinflow/core'
import { useEffect, useState } from 'react'
import { type BoardPart, boardMoment, paginate } from '@/features/devices/board-pages.ts'
import { useApi } from '@/shared/api'
import { fileUrl } from '@/shared/api/client'
import { useT } from '@/shared/i18n'
import { cx } from '@/shared/lib/cx'
import { EmptyState, ErrorState, LinkButton, Loading } from '@/shared/ui'

/** Lines of a page: a heading or a dish each. */
const LINES = { landscape: 7, portrait: 12 }

/** A screen in the venue that shows the menu. Paired once; prices and what has run out follow by themselves. */
export default function MenuBoardPage() {
  const t = useT('devices')
  const shown = useApi(devicesApi.menuBoard, {
    live: ['catalog'],
    // Happy hour starts and ends by the clock, without anybody saving anything.
    every: 30_000,
  })
  if (shown.error?.status === 401) {
    return (
      <main className="grid min-h-dvh place-items-center p-6">
        <EmptyState
          title={t('board.pair')}
          action={<LinkButton to="/device">{t('display.pair_action')}</LinkButton>}
        />
      </main>
    )
  }
  if (!shown.data) {
    return shown.error ? <ErrorState error={shown.error} onRetry={() => shown.refetch()} /> : <Loading />
  }
  return <Board view={shown.data} />
}

function useClock(): number {
  const [at, setAt] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setAt(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  return at
}

/** A television hung upright still sends a wide picture: then the page is turned a quarter. */
function useTurned(portrait: boolean): boolean {
  const [wide, setWide] = useState(() => window.innerWidth > window.innerHeight)
  useEffect(() => {
    const measure = () => setWide(window.innerWidth > window.innerHeight)
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])
  return portrait && wide
}

function Board({ view }: { view: MenuBoardView }) {
  const t = useT('devices')
  const at = useClock()
  const { board } = view
  const turned = useTurned(board?.orientation === 'portrait')
  if (!board) {
    return (
      <main className="grid min-h-dvh place-items-center p-6">
        <EmptyState title={t('board.none')} body={t('board.none_body')} />
      </main>
    )
  }
  const pages = paginate(view.sections, LINES[board.orientation])
  const moment = boardMoment({
    pages: pages.length,
    screens: board.screens.length,
    position: view.position,
    pageSeconds: board.pageSeconds,
    language: board.language,
    at,
  })
  const languages = moment.language === 'side' ? (['en', 'ar'] as const) : [moment.language]
  const venue = (lang: 'en' | 'ar') => (lang === 'ar' ? (view.venueNameAr ?? view.venueName) : view.venueName)
  return (
    <main
      data-theme="night"
      className={cx(
        'grid content-start gap-[2vmin] overflow-hidden bg-canvas p-[3vmin] text-ink',
        turned ? 'fixed start-1/2 top-1/2 h-[100vw] w-[100vh]' : 'min-h-dvh',
      )}
      style={turned ? { transform: 'translate(-50%, -50%) rotate(90deg)' } : undefined}
    >
      <h1 className="flex justify-between gap-4 text-[4vmin] font-bold">
        <Both languages={languages} text={venue} />
      </h1>
      {(pages[moment.page] ?? []).map((part) => (
        <Part key={part.id} part={part} languages={languages} />
      ))}
      {view.calories && (
        <div className="text-[2vmin] text-ink-soft">
          {languages.map((lang) => (
            <p key={lang} lang={lang} dir={lang === 'ar' ? 'rtl' : 'ltr'}>
              {WORDS[lang].daily}
            </p>
          ))}
        </div>
      )}
    </main>
  )
}

/**
 * The board speaks its own languages, whatever the screen's browser is set to, so its few words are here in both
 * rather than in the reader's language.
 */
const WORDS = {
  en: {
    soldOut: 'Sold out',
    kcal: 'kcal',
    perKg: 'per kg',
    daily: 'Daily energy needs: 2000 kcal for ages 13 and over, 1500 kcal for ages 4 to 12.',
  },
  ar: {
    soldOut: 'نفد',
    kcal: 'سعرة',
    perKg: 'للكيلو',
    daily:
      'الاحتياج اليومي من الطاقة: 2000 سعرة حرارية لمن عمره 13 سنة فأكثر، و1500 سعرة للأطفال من 4 إلى 12 سنة.',
  },
}

/** A name in each language of the moment, at the two ends of its line. Said once when it is the same. */
function Both({
  languages,
  text,
}: {
  languages: readonly ('en' | 'ar')[]
  text: (lang: 'en' | 'ar') => string
}) {
  const said = languages.filter((lang, i) => i === 0 || text(lang) !== text(languages[0] as 'en'))
  return said.map((lang) => (
    <bdi key={lang} lang={lang}>
      {text(lang)}
    </bdi>
  ))
}

function Part({ part, languages }: { part: BoardPart; languages: readonly ('en' | 'ar')[] }) {
  return (
    <section aria-label={languages[0] === 'ar' ? (part.nameAr ?? part.name) : part.name}>
      <h2 className="mb-[1vmin] flex justify-between gap-4 border-b border-line text-[3.5vmin] font-semibold">
        <Both
          languages={languages}
          text={(lang) => (lang === 'ar' ? (part.nameAr ?? part.name) : part.name)}
        />
      </h2>
      <ul className="grid gap-[1vmin]">
        {part.items.map((item) => (
          <Line key={item.id} item={item} languages={languages} />
        ))}
      </ul>
    </section>
  )
}

function Line({ item, languages }: { item: MenuBoardItem; languages: readonly ('en' | 'ar')[] }) {
  const words = WORDS[languages[0] ?? 'en']
  return (
    <li className="flex items-center gap-[2vmin] text-[3vmin]" data-sold-out={item.soldOut || undefined}>
      {item.pictureFileId && (
        <img
          src={fileUrl(item.pictureFileId, 320)}
          alt=""
          className="size-[7vmin] rounded-card object-cover"
        />
      )}
      <span
        className={cx(
          'flex flex-1 justify-between gap-[3vmin]',
          item.soldOut && 'text-ink-soft line-through',
        )}
      >
        <Both
          languages={languages}
          text={(lang) => (lang === 'ar' ? (item.nameAr ?? item.name) : item.name)}
        />
      </span>
      {item.calories !== null && (
        <span className="text-[2.2vmin] text-ink-soft">
          <bdi className="num">{item.calories}</bdi> {words.kcal}
        </span>
      )}
      {item.soldOut ? (
        <strong className="text-warn">{languages.map((lang) => WORDS[lang].soldOut).join(' · ')}</strong>
      ) : (
        <span className="flex items-baseline gap-[1vmin] font-semibold">
          {item.usualPriceFils !== null && (
            <s className="text-[2.2vmin] text-ink-soft num">
              <bdi>{formatAed(item.usualPriceFils)}</bdi>
            </s>
          )}
          <bdi className="num">{formatAed(item.priceFils)}</bdi>
          {item.byWeight && <span className="text-[2.2vmin]">{words.perKg}</span>}
        </span>
      )}
    </li>
  )
}
