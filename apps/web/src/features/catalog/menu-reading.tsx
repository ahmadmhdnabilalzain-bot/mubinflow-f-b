import { catalogApi, type MenuReading, type ReadDish } from '@mubinflow/contracts'
import { formatAed, parseAed, plainDecimal } from '@mubinflow/core'
import { useId, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { fileUrl, uploadFile, useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { Badge, Button, Card, CheckboxField, TextArea, TextField, useErrorText } from '@/shared/ui'

type Choice = { name: string; nameAr: string; price: string }
type Draft = {
  key: number
  doubts: MenuReading['dishes'][number]['doubts']
  section: string
  sectionAr: string
  name: string
  nameAr: string
  description: string
  price: string
  sizes: Choice[]
  extras: Choice[]
  checked: boolean
  dropped: boolean
}

const written = (fils: number | null) => (fils === null ? '' : formatAed(fils).replaceAll(',', ''))
const toDraft = (dish: MenuReading['dishes'][number], key: number): Draft => {
  const choice = (c: ReadDish['sizes'][number]) => ({
    name: c.name,
    nameAr: c.nameAr,
    price: written(c.priceFils),
  })
  return {
    key,
    doubts: dish.doubts,
    section: dish.section,
    sectionAr: dish.sectionAr,
    name: dish.name,
    nameAr: dish.nameAr,
    description: dish.description,
    price: written(dish.priceFils),
    sizes: dish.sizes.map(choice),
    extras: dish.extras.map(choice),
    checked: false,
    dropped: false,
  }
}

/** The words for a code that came back as data rather than as a failed request. */
function useProblemText() {
  const { lookup } = useI18n()
  return (code: string | null) =>
    lookup('catalog', `import.problem.${code}`) ??
    lookup('catalog', `errors.${code}`) ??
    lookup('ai', `errors.${code}`) ??
    lookup('ai', 'errors.failed') ??
    ''
}

/** Dirhams as typed, or null when that is not a price. */
function fils(text: string): number | null {
  try {
    const value = parseAed(plainDecimal(text.trim()) ?? text.trim())
    return value >= 0 ? value : null
  } catch {
    return null
  }
}

/** A dish can be ticked when it has a name and every price it needs. */
const complete = (d: Draft) =>
  d.name.trim() !== '' &&
  (d.sizes.length > 0 || fils(d.price) !== null) &&
  [...d.sizes, ...d.extras].every((c) => fils(c.price) !== null)

const toDish = (d: Draft) => {
  const choice = (c: Choice) => ({ name: c.name, nameAr: c.nameAr, priceFils: fils(c.price) })
  return {
    section: d.section,
    sectionAr: d.sectionAr,
    name: d.name,
    nameAr: d.nameAr,
    description: d.description,
    priceFils: d.sizes.length > 0 ? null : fils(d.price),
    sizes: d.sizes.map(choice),
    extras: d.extras.map(choice),
    checked: true as const,
  }
}

function DishCard({ dish, change }: { dish: Draft; change: (next: Draft) => void }) {
  const t = useT('catalog')
  // Any correction has to be looked at again.
  const edit = (part: Partial<Draft>) => change({ ...dish, ...part, checked: false })
  const priceField = (list: 'sizes' | 'extras', label: 'reading.size_price' | 'reading.extra_price') =>
    dish[list].map((c, i) => (
      <TextField
        // The choices of a read dish never move.
        // biome-ignore lint/suspicious/noArrayIndexKey: position is what names them
        key={`${list}${i}`}
        label={t(label, { name: c.name })}
        inputMode="decimal"
        value={c.price}
        onChange={(e) =>
          edit({ [list]: dish[list].map((x, n) => (n === i ? { ...x, price: e.target.value } : x)) })
        }
      />
    ))
  return (
    <li className="grid gap-3 rounded-card border border-line p-4" data-testid="read-dish">
      <div className="flex flex-wrap items-center gap-2">
        <strong className="me-auto">{dish.name}</strong>
        {dish.doubts.map((d) => (
          <Badge key={d} tone="warn">
            {t(`reading.doubt.${d}`)}
          </Badge>
        ))}
        <Button
          variant="secondary"
          onClick={() => change({ ...dish, dropped: !dish.dropped, checked: false })}
        >
          {t(dish.dropped ? 'reading.keep' : 'reading.drop')}
        </Button>
      </div>
      {!dish.dropped && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <TextField
              label={t('field.item')}
              value={dish.name}
              onChange={(e) => edit({ name: e.target.value })}
            />
            <TextField
              label={t('reading.name_ar')}
              dir="rtl"
              value={dish.nameAr}
              onChange={(e) => edit({ nameAr: e.target.value })}
            />
            <TextField
              label={t('reading.section')}
              value={dish.section}
              onChange={(e) => edit({ section: e.target.value })}
            />
            {dish.sizes.length === 0 && (
              <TextField
                label={t('import.price')}
                inputMode="decimal"
                value={dish.price}
                onChange={(e) => edit({ price: e.target.value })}
              />
            )}
            {priceField('sizes', 'reading.size_price')}
            {priceField('extras', 'reading.extra_price')}
          </div>
          <TextArea
            label={t('reading.description')}
            rows={2}
            value={dish.description}
            onChange={(e) => edit({ description: e.target.value })}
          />
          <CheckboxField
            label={t('reading.checked')}
            checked={dish.checked}
            disabled={!complete(dish)}
            onChange={(checked) => change({ ...dish, checked })}
          />
        </>
      )}
    </li>
  )
}

function Review({ reading, brandId, menuId }: { reading: MenuReading; brandId: string; menuId: string }) {
  const t = useT('catalog')
  const errorText = useErrorText('catalog')
  const problemText = useProblemText()
  const [drafts, setDrafts] = useState(() => reading.dishes.map(toDraft))
  const apply = useAction(catalogApi.applyMenuReading, {
    refreshes: [catalogApi.listItems, catalogApi.listMenus, catalogApi.getMenu],
  })
  const kept = drafts.filter((d) => !d.dropped)
  const unchecked = kept.filter((d) => !d.checked).length

  if (apply.data) {
    const skipped = apply.data.rows.filter((r) => r.action === 'skip')
    return (
      <div className="grid gap-2">
        <p role="status" className="font-semibold">
          {t('reading.added', { count: apply.data.rows.length - skipped.length })}
        </p>
        {skipped.map((r) => (
          <p key={r.name}>
            {t('reading.not_added')}: {r.name} ({problemText(r.code)})
          </p>
        ))}
        <Link to="/menu/items" className="justify-self-start font-medium underline">
          {t('reading.then')}
        </Link>
      </div>
    )
  }
  return (
    <div className="grid gap-4">
      <p className="font-semibold">{t('reading.found', { count: drafts.length })}</p>
      <ul className="grid gap-3">
        {drafts.map((dish) => (
          <DishCard
            key={dish.key}
            dish={dish}
            change={(next) => setDrafts((all) => all.map((d) => (d.key === next.key ? next : d)))}
          />
        ))}
      </ul>
      {unchecked > 0 && <p className="text-ink-soft">{t('reading.unchecked', { count: unchecked })}</p>}
      {apply.error && (
        <p role="alert" className="text-danger">
          {errorText(apply.error)}
        </p>
      )}
      <Button
        className="justify-self-start"
        busy={apply.isPending}
        disabled={unchecked > 0 || kept.length === 0}
        onClick={() =>
          apply.mutate({
            params: { id: reading.id },
            body: { brandId, menuId: menuId || null, dishes: kept.map(toDish) },
          })
        }
      >
        {t('reading.apply', { count: kept.length })}
      </Button>
    </div>
  )
}

/** Reads a photo or PDF of a menu with the company's model, then has a person go through every dish. */
export function MenuReadingCard({ brandId, menuId }: { brandId: string; menuId: string }) {
  const t = useT('catalog')
  const modelError = useErrorText('ai')
  const problemText = useProblemText()
  const fileId = useId()
  const [search, setSearch] = useSearchParams()
  const id = search.get('reading') ?? ''
  const reading = useApi(catalogApi.menuReading, { params: { id }, enabled: id !== '', live: ['ai'] })
  const start = useAction(catalogApi.readMenu)
  const [uploading, setUploading] = useState(false)
  const [failed, setFailed] = useState<unknown>(null)

  const choose = async (file: File | undefined) => {
    if (!file) return
    setFailed(null)
    start.reset()
    setUploading(true)
    try {
      const saved = await uploadFile(file, { origin: 'document' })
      const job = await start.mutateAsync({ body: { fileId: saved.id } })
      setSearch({ reading: job.id }, { replace: true })
    } catch (error) {
      setFailed(error)
    } finally {
      setUploading(false)
    }
  }
  const data = id ? reading.data : undefined
  return (
    <Card title={t('reading.title')}>
      <p className="mb-4 text-ink-soft">{t('reading.intro')}</p>
      {!id && (
        <div className="grid gap-1.5">
          <label htmlFor={fileId} className="text-sm font-medium">
            {t('reading.file')}
          </label>
          <input
            id={fileId}
            type="file"
            accept="image/*,application/pdf"
            disabled={uploading}
            className="w-full min-w-0 rounded-control border border-line bg-surface p-2"
            onChange={(e) => choose(e.target.files?.[0])}
          />
        </div>
      )}
      {(uploading || data?.status === 'waiting' || data?.status === 'working') && (
        <p role="status">{t('reading.working')}</p>
      )}
      {failed !== null && (
        <p role="alert" className="mt-3 text-danger">
          {modelError(failed)}
        </p>
      )}
      {data && (
        <div className="grid gap-4">
          <div className="flex flex-wrap items-center gap-4">
            <a href={fileUrl(data.fileId)} target="_blank" rel="noreferrer" className="underline">
              {t('reading.paper')}
            </a>
            <Button variant="secondary" onClick={() => setSearch({}, { replace: true })}>
              {t('reading.again')}
            </Button>
          </div>
          {data.status === 'failed' && (
            <p role="alert" className="text-danger">
              {problemText(data.problem)}
            </p>
          )}
          {data.used && <p>{t('reading.used')}</p>}
          {data.status === 'done' && !data.used && (
            <Review key={data.id} reading={data} brandId={brandId} menuId={menuId} />
          )}
        </div>
      )}
    </Card>
  )
}
