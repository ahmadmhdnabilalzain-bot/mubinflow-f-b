import { type LibraryCard, libraryApi } from '@mubinflow/contracts'
import { Check, Search } from 'lucide-react'
import { useDeferredValue, useState } from 'react'
import { useSession } from '@/entities/session'
import { useApi } from '@/shared/api'
import { useI18n, useLocalName, useT } from '@/shared/i18n'
import { cx } from '@/shared/lib/cx'
import { Badge, Button, EmptyState, QueryView, TextField } from '@/shared/ui'
import { LibraryPicture } from './picture.tsx'

export const COURSES = [
  'breakfast',
  'starter',
  'soup',
  'salad',
  'main',
  'side',
  'bakery',
  'dessert',
  'hot_drink',
  'cold_drink',
  'juice',
  'mocktail',
  'cocktail',
  'shisha',
] as const

const PAGE = 48

/**
 * Finding dishes: type in either language, or pick a course. chosen marks the cards picked so far; onPick is
 * called with a card that was pressed. Dishes the brand already has cannot be picked again.
 */
export function DishSearch({
  brandId,
  chosen,
  onPick,
  allowAdded = false,
}: {
  brandId: string
  chosen: ReadonlySet<string>
  onPick: (dish: LibraryCard) => void
  /** The item editor fills one item from a dish, so it may also take one the brand already has. */
  allowAdded?: boolean
}) {
  const t = useT('library')
  const { lang } = useI18n()
  const localName = useLocalName()
  const { me } = useSession()
  // The server leaves out drinks and shisha without a licence; their empty courses are not offered either.
  const licensed = (pick: 'alcoholLicensed' | 'shishaLicensed') =>
    me.branches.some((b) => b.emirate !== 'SHJ' && b[pick])
  const offered = (c: string) =>
    c === 'cocktail' ? licensed('alcoholLicensed') : c === 'shisha' ? licensed('shishaLicensed') : true
  const [text, setText] = useState('')
  const [course, setCourse] = useState('')
  const [limit, setLimit] = useState(PAGE)
  const typed = useDeferredValue(text)
  const found = useApi(libraryApi.search, {
    query: { brandId, q: typed.trim(), limit, ...(course ? { course } : {}) },
    keepPrevious: true,
    live: ['catalog'],
  })
  const chip = (value: string, label: string) => (
    <button
      key={value}
      type="button"
      aria-pressed={course === value}
      onClick={() => {
        setCourse(value)
        setLimit(PAGE)
      }}
      className={cx(
        'min-h-10 shrink-0 rounded-full border px-4 text-sm font-medium whitespace-nowrap',
        course === value ? 'border-brand bg-brand text-on-brand' : 'border-line bg-surface hover:bg-sunken',
      )}
    >
      {label}
    </button>
  )
  return (
    <div className="grid min-w-0 gap-4">
      <TextField
        type="search"
        label={t('search.label')}
        hint={t('search.hint')}
        start={<Search className="size-5" aria-hidden />}
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          setLimit(PAGE)
        }}
        autoFocus
      />
      <fieldset className="flex min-w-0 flex-wrap gap-2">
        <legend className="sr-only">{t('search.course')}</legend>
        {chip('', t('common:all'))}
        {COURSES.filter((c) => offered(c)).map((c) => chip(c, t(`course.${c}`)))}
      </fieldset>
      <QueryView query={found}>
        {({ total, dishes }) =>
          total === 0 ? (
            <EmptyState title={t('search.nothing')} body={t('search.nothing_body')} />
          ) : (
            <>
              <p role="status" className="text-sm text-ink-soft">
                {t('search.found', { count: total })}
              </p>
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 2xl:grid-cols-7">
                {dishes.map((dish) => {
                  const taken = dish.itemId !== null && !allowAdded
                  const on = chosen.has(dish.key)
                  return (
                    <li key={dish.key} className="min-w-0">
                      <button
                        type="button"
                        disabled={taken}
                        aria-pressed={allowAdded ? undefined : on}
                        onClick={() => onPick(dish)}
                        className={cx(
                          'relative flex size-full flex-col gap-2 rounded-card border bg-surface p-2 text-start',
                          on ? 'border-brand ring-2 ring-brand' : 'border-line hover:bg-sunken',
                          taken && 'opacity-60',
                        )}
                      >
                        <LibraryPicture pictureKey={dish.pictureKey} className="aspect-square w-full" />
                        {on && (
                          <span className="absolute end-3 top-3 grid size-8 place-items-center rounded-full bg-brand text-on-brand">
                            <Check className="size-5" strokeWidth={3} aria-hidden />
                          </span>
                        )}
                        <span className={cx('min-w-0 font-medium break-words', !dish.pictureKey && 'pe-9')}>
                          {localName(dish)}
                        </span>
                        <span className="text-sm text-ink-soft" dir={lang === 'ar' ? 'ltr' : 'rtl'}>
                          {lang === 'ar' ? dish.name : dish.nameAr}
                        </span>
                        {taken && <Badge tone="good">{t('search.added')}</Badge>}
                      </button>
                    </li>
                  )
                })}
              </ul>
              {total > dishes.length && (
                <Button
                  variant="secondary"
                  className="justify-self-center"
                  onClick={() => setLimit(limit + PAGE)}
                >
                  {t('common:more')}
                </Button>
              )}
            </>
          )
        }
      </QueryView>
    </div>
  )
}
