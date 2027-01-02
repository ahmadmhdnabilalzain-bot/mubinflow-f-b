import { type BookPage, type CookLanguage, stockApi } from '@mubinflow/contracts'
import { ImagePlus, Lock, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { PosHeader } from '@/features/ordering/pos-header.tsx'
import { fileUrl, uploadFile, useAction, useApi } from '@/shared/api'
import { useLocalName, useOtherName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { STAFF_LANGUAGES } from '@/shared/i18n/staff-languages.ts'
import { cx } from '@/shared/lib/cx'
import {
  Badge,
  Button,
  EmptyState,
  IconButton,
  QueryView,
  ScreenBody,
  SelectField,
  TextArea,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

/** The book the cooks read: how each dish is made and how it should look. It never shows what anything costs. */
export default function RecipeBookPage() {
  const t = useT('stock')
  const localName = useLocalName()
  const book = useApi(stockApi.recipeBook, { live: ['stock'] })
  const [chosen, setChosen] = useState('')
  const [search, setSearch] = useState('')
  const wanted = search.trim().toLowerCase()
  return (
    <div className="flex h-full flex-col">
      <PosHeader title={t('book.title')} />
      <ScreenBody className="p-3 sm:p-4">
        <QueryView query={book}>
          {(entries) =>
            entries.length === 0 ? (
              <EmptyState title={t('book.empty')} body={t('book.empty_body')} />
            ) : (
              <div className="grid items-start gap-4 md:grid-cols-[18rem_1fr]">
                <div className="grid gap-2">
                  <TextField
                    label={t('book.search')}
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                  <ul className="grid max-h-[40dvh] gap-1 overflow-y-auto md:max-h-none">
                    {entries
                      .filter((e) => `${e.name} ${e.nameAr ?? ''}`.toLowerCase().includes(wanted))
                      .map((e) => (
                        <li key={e.menuItemId}>
                          <button
                            type="button"
                            aria-pressed={chosen === e.menuItemId}
                            onClick={() => setChosen(e.menuItemId)}
                            className={cx(
                              'flex min-h-14 w-full items-center gap-2 rounded-control border px-3 text-start text-lg',
                              chosen === e.menuItemId
                                ? 'border-brand bg-brand-soft'
                                : 'border-line bg-surface',
                            )}
                          >
                            <span className="min-w-0 flex-1">{localName(e)}</span>
                            {e.approved && (
                              <Lock className="size-4 shrink-0" aria-label={t('book.approved')} />
                            )}
                          </button>
                        </li>
                      ))}
                  </ul>
                </div>
                {chosen ? (
                  <Recipe key={chosen} id={chosen} />
                ) : (
                  <p className="p-4 text-ink-soft">{t('book.choose')}</p>
                )}
              </div>
            )
          }
        </QueryView>
      </ScreenBody>
    </div>
  )
}

function Recipe({ id }: { id: string }) {
  const page = useApi(stockApi.recipeBookPage, { params: { id }, live: ['stock'] })
  return <QueryView query={page}>{(data) => <Dish data={data} />}</QueryView>
}

function Dish({ data }: { data: BookPage }) {
  const t = useT('stock')
  const localName = useLocalName()
  const otherName = useOtherName()
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('stock')
  const { can } = useSession()
  const onError = (e: unknown) => toast('error', errorText(e))
  const refreshes = [stockApi.recipeBook, stockApi.recipeBookPage]
  const approve = useAction(stockApi.approveRecipe, { refreshes })
  const add = useAction(stockApi.addRecipePhoto, { refreshes })
  const remove = useAction(stockApi.removeRecipePhoto, { refreshes })
  const locked = data.approvedBy !== null
  const mayEdit = can('stock.recipes') && !locked
  const choose = async (file: File | undefined) => {
    if (!file) return
    try {
      const { id } = await uploadFile(file, { isPublic: false })
      await add.mutateAsync({ params: { id: data.menuItemId }, body: { fileId: id } })
    } catch (e) {
      onError(e)
    }
  }
  return (
    <article className="grid gap-4 rounded-card border border-line bg-surface p-4 text-lg">
      <header className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-2xl font-semibold">{localName(data)}</h2>
          {otherName(data) && <p dir="auto">{otherName(data)}</p>}
        </div>
        {locked && <Badge tone="good">{t('book.approved_by', { name: data.approvedBy ?? '' })}</Badge>}
        {can('stock.approve_recipes') && (
          <Button
            variant="secondary"
            size="lg"
            busy={approve.isPending}
            onClick={() =>
              approve.mutate({ params: { id: data.menuItemId }, body: { approved: !locked } }, { onError })
            }
          >
            {locked ? t('book.unlock') : t('book.approve')}
          </Button>
        )}
      </header>
      {data.photos.length > 0 && (
        <ul className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          {data.photos.map((photo, i) => (
            <li key={photo.id} className="relative">
              <img
                src={fileUrl(photo.fileId, 640)}
                alt={t('book.photo_of', { number: i + 1, name: localName(data) })}
                className="aspect-square w-full rounded-control object-cover"
              />
              {mayEdit && (
                <IconButton
                  label={t('book.remove_photo', { number: i + 1 })}
                  className="absolute end-1 top-1 bg-surface/90"
                  onClick={() => remove.mutate({ params: { id: photo.id } }, { onError })}
                >
                  <Trash2 className="size-5" aria-hidden />
                </IconButton>
              )}
            </li>
          ))}
        </ul>
      )}
      {mayEdit && (
        <label className="inline-flex min-h-14 cursor-pointer items-center justify-center gap-2 justify-self-start rounded-control border border-line px-4 font-medium focus-within:outline-3 focus-within:outline-brand hover:bg-sunken">
          <ImagePlus className="size-5" aria-hidden />
          {t('book.add_photo')}
          <input
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={(e) => {
              choose(e.target.files?.[0])
              e.target.value = ''
            }}
          />
        </label>
      )}
      <section>
        <h3 className="font-semibold">{t('book.amounts')}</h3>
        <ul className="divide-y divide-line">
          {data.ingredients.map((i) => (
            <li key={i.name} className="flex justify-between gap-3 py-2">
              <span>{localName(i)}</span>
              <span className="font-semibold num">
                {format.number(i.qty / 1_000)} {t(`book.unit.${i.unit}`)}
              </span>
            </li>
          ))}
        </ul>
      </section>
      {data.steps.length > 0 && (
        <section>
          <h3 className="font-semibold">{t('book.steps')}</h3>
          <ol className="list-decimal ps-6">
            {data.steps.map((step) => (
              <li key={step} className="py-1">
                {step}
              </li>
            ))}
          </ol>
        </section>
      )}
      <Languages data={data} mayEdit={mayEdit} />
    </article>
  )
}

/** The steps again for cooks who read another language. The kitchen screen shows each cook their own. */
function Languages({ data, mayEdit }: { data: BookPage; mayEdit: boolean }) {
  const t = useT('stock')
  const toast = useToast()
  const errorText = useErrorText('stock')
  const [language, setLanguage] = useState<CookLanguage>('hi')
  const [draft, setDraft] = useState<Partial<Record<CookLanguage, string>>>({})
  const save = useAction(stockApi.saveRecipeSteps, {
    refreshes: [stockApi.recipeBookPage],
    onDone: () => toast('done', t('common:saved')),
  })
  const written = data.translations.find((w) => w.language === language)
  const nameOf = (code: CookLanguage) => STAFF_LANGUAGES.find((l) => l.code === code)?.name ?? code
  if (!mayEdit && data.translations.length === 0) return null
  const text = draft[language] ?? written?.text ?? ''
  return (
    <section className="grid gap-2" aria-label={t('book.languages')}>
      <h3 className="font-semibold">{t('book.languages')}</h3>
      <p className="text-base text-ink-soft">{t('book.languages_hint')}</p>
      {data.translations.length > 0 && (
        <ul className="flex flex-wrap gap-2 text-base">
          {data.translations.map((w) => (
            <li key={w.language}>
              <Badge tone={w.stale ? 'warn' : 'good'}>
                {w.stale ? t('book.stale', { language: nameOf(w.language) }) : nameOf(w.language)}
              </Badge>
            </li>
          ))}
        </ul>
      )}
      {mayEdit && (
        <>
          <SelectField
            label={t('book.language')}
            value={language}
            onChange={(e) => setLanguage(e.target.value as CookLanguage)}
            options={STAFF_LANGUAGES.map((l) => ({ value: l.code, label: l.name }))}
          />
          <TextArea
            label={t('book.steps_in', { language: nameOf(language) })}
            rows={5}
            dir="auto"
            value={text}
            onChange={(e) => setDraft({ ...draft, [language]: e.target.value })}
          />
          <div>
            <Button
              size="lg"
              busy={save.isPending}
              onClick={() =>
                save.mutate(
                  { params: { id: data.menuItemId, language }, body: { text } },
                  { onError: (e) => toast('error', errorText(e)) },
                )
              }
            >
              {t('book.save_steps')}
            </Button>
          </div>
        </>
      )}
    </section>
  )
}
