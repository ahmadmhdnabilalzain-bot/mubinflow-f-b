import {
  CalorieMethod,
  catalogApi,
  englishName,
  type ItemDetail,
  ItemInput,
  type ItemType,
  type LibraryPrefill,
  NutriMark,
  type OptionGroup,
  stockApi,
} from '@mubinflow/contracts'
import { mayBeSealedDrink, newId } from '@mubinflow/core'
import { Archive, ChevronLeft, Copy, Plus, RotateCcw, Trash2, X } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { Controller, FormProvider, useFieldArray, useFormContext, useWatch } from 'react-hook-form'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { useSession } from '@/entities/session'
import { DishFactsFields } from '@/features/catalog/dish-facts-fields'
import { GroupDialog } from '@/features/catalog/group-dialog'
import { COMMON_TAGS, useMenuOptions, useTagLabel } from '@/features/catalog/options'
import { PhonePreview } from '@/features/catalog/phone-preview'
import { PictureField } from '@/features/catalog/picture-field'
import { FilePicker } from '@/features/compliance/common'
import { DescribeDish } from '@/features/library/describe'
import { LibraryPicker } from '@/features/library/picker'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useZodForm } from '@/shared/lib/form'
import {
  Badge,
  Button,
  Card,
  ChipGroup,
  ErrorState,
  IconButton,
  ImageUpload,
  Loading,
  MoneyField,
  SelectField,
  TextArea,
  TextField,
  Toggle,
  useErrorText,
  useToast,
} from '@/shared/ui'

export default function MenuItemPage() {
  const { itemId = '' } = useParams()
  const isNew = itemId === 'new'
  const item = useApi(catalogApi.getItem, { params: { id: itemId }, enabled: !isNew })
  const groups = useApi(catalogApi.listGroups)
  // The form keeps what it opened with. A refresh in the background must not throw away what is being typed,
  // and saving over someone else's change is refused by the server.
  const [opened, setOpened] = useState<ItemDetail | null>(null)
  const [round, setRound] = useState(0)
  if (item.data && !item.isFetching && opened?.id !== item.data.id) setOpened(item.data)
  const reload = () => {
    setOpened(null)
    setRound(round + 1)
  }
  if (item.error) return <ErrorState error={item.error} onRetry={() => item.refetch()} />
  if (groups.error) return <ErrorState error={groups.error} onRetry={() => groups.refetch()} />
  const current = isNew || opened?.id !== itemId ? null : opened
  if (!groups.data || (!isNew && !current)) return <Loading />
  return <Editor key={`${itemId}-${round}`} item={current} groups={groups.data} onChanged={reload} />
}

type Values = (typeof ItemInput)['_input']

const textOrNull = { setValueAs: (v: string | null) => v?.trim() || null }
const numberOrNull = { setValueAs: (v: unknown) => (v === '' || v === null ? null : Number(v)) }

function Editor({
  item,
  groups,
  onChanged,
}: {
  item: ItemDetail | null
  groups: OptionGroup[]
  onChanged: () => void
}) {
  const t = useT('catalog')
  const localName = useLocalName()
  const toast = useToast()
  const errorText = useErrorText('catalog')
  const navigate = useNavigate()
  const [search] = useSearchParams()
  const { me, can } = useSession()
  const editable = can('catalog.manage_menu') && item?.status !== 'archived'
  const sectionId = search.get('section')
  const refreshes = [
    catalogApi.getItem,
    catalogApi.listItems,
    catalogApi.getMenu,
    catalogApi.checkMenu,
    catalogApi.priceHistory,
  ]
  const back = () => navigate(-1)
  const create = useAction(catalogApi.createItem, {
    refreshes,
    onDone: ({ id }) => {
      toast('done', t('common:saved'))
      // Saved from a menu: go back to it. Otherwise stay on the new item.
      if (sectionId) back()
      else navigate(`/menu/items/${id}`, { replace: true })
    },
  })
  const update = useAction(catalogApi.updateItem, { refreshes })
  // Said once the saved item is back from the server, so the form that follows is the saved one.
  const saved = () => {
    toast('done', t('common:saved'))
    onChanged()
  }
  const copy = useAction(catalogApi.copyItem, {
    refreshes,
    onDone: ({ id }) => navigate(`/menu/items/${id}`),
  })
  const archive = useAction(catalogApi.archiveItem, { refreshes })
  const restore = useAction(catalogApi.restoreItem, { refreshes })

  const form = useZodForm(ItemInput, 'catalog', {
    brandId: item?.brandId ?? search.get('brand') ?? me.brands[0]?.id ?? '',
    name: item ? englishName(item) : '',
    nameAr: item?.nameAr ?? '',
    description: item?.description ?? '',
    descriptionAr: item?.descriptionAr ?? '',
    type: item?.type ?? 'food',
    soldBy: item?.soldBy ?? 'portion',
    priceUnit: item?.priceUnit ?? 'kg',
    minQty: item?.minQty ?? 1,
    perPerson: item?.perPerson ?? false,
    marketPrice: item?.marketPrice ?? false,
    priceFils: item?.priceFils ?? (null as unknown as number),
    vatCategory: item?.vatCategory ?? 'S',
    prepArea: item?.prepArea ?? 'kitchen',
    picture: item?.picture ?? null,
    allergens: item?.allergens ?? [],
    allergensConfirmed: item?.allergensConfirmed ?? false,
    diets: item?.diets ?? [],
    tags: item?.tags ?? [],
    containsAlcohol: item?.containsAlcohol ?? false,
    containsPork: item?.containsPork ?? false,
    minAge: item?.minAge ?? null,
    calories: item?.calories ?? null,
    calorieMethod: item?.calorieMethod ?? null,
    calorieEvidenceFileId: item?.calorieEvidenceFileId ?? null,
    forChildren: item?.forChildren ?? false,
    healthyApproval: item?.healthyApproval ?? null,
    nutriMark: item?.nutriMark ?? null,
    portionGrams: item?.portionGrams ?? null,
    pieces: item?.pieces ?? null,
    serves: item?.serves ?? null,
    sizePhotoFileId: item?.sizePhotoFileId ?? null,
    prepMinutes: item?.prepMinutes ?? null,
    barcode: item?.barcode ?? null,
    sku: item?.sku ?? null,
    notInBranches: item?.notInBranches ?? [],
    dishNumber: item?.dishNumber ?? null,
    newUntil: item?.newUntil ?? null,
    servedFrom: item?.servedFrom ?? null,
    availableFrom: item?.availableFrom ?? null,
    originCountry: item?.originCountry ?? null,
    drinkStyle: item?.drinkStyle ?? null,
    drinkStyleAr: item?.drinkStyleAr ?? null,
    abvBp: item?.abvBp ?? null,
    proteinG: item?.proteinG ?? null,
    raw: item?.raw ?? false,
    noDiscounts: item?.noDiscounts ?? false,
    groupIds: item?.groupIds ?? [],
    comboSteps: item?.comboSteps ?? [],
    ...(item ? { version: item.version } : {}),
    sectionId,
  })
  const submit = form.handleSubmit((body) =>
    item ? update.mutate({ params: { id: item.id }, body }, { onSuccess: saved }) : create.mutate({ body }),
  )
  const error = create.error ?? update.error ?? copy.error ?? archive.error ?? restore.error
  const errorCount = Object.keys(form.formState.errors).length
  const title = item ? localName(item) : t('items.new')

  return (
    <FormProvider {...form}>
      <button
        type="button"
        onClick={back}
        className="mb-3 inline-flex items-center gap-1 text-sm text-ink-soft"
      >
        <ChevronLeft className="size-4 rtl:-scale-x-100" aria-hidden />
        {t('common:back')}
      </button>
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h1 className="flex items-center gap-2 text-2xl font-semibold">
          {title}
          {item?.status === 'archived' && <Badge>{t('status.archived')}</Badge>}
        </h1>
        {item && can('catalog.manage_menu') && (
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              icon={<Copy className="size-4" aria-hidden />}
              busy={copy.isPending}
              onClick={() => copy.mutate({ params: { id: item.id } })}
            >
              {t('items.copy')}
            </Button>
            {item.status === 'active' ? (
              <Button
                variant="secondary"
                icon={<Archive className="size-4" aria-hidden />}
                busy={archive.isPending}
                onClick={() => archive.mutate({ params: { id: item.id } }, { onSuccess: onChanged })}
              >
                {t('items.archive')}
              </Button>
            ) : (
              <Button
                variant="secondary"
                icon={<RotateCcw className="size-4" aria-hidden />}
                busy={restore.isPending}
                onClick={() => restore.mutate({ params: { id: item.id } }, { onSuccess: onChanged })}
              >
                {t('items.restore')}
              </Button>
            )}
          </div>
        )}
      </header>
      {item && item.placements.length > 0 && (
        <p className="mb-4 text-sm text-ink-soft">
          {t('items.on')}{' '}
          {item.placements.map((p, i) => (
            <span key={p.sectionId}>
              {i > 0 && ' · '}
              <Link className="underline underline-offset-4" to={`/menu/menus/${p.menuId}`}>
                {localName({ name: p.menuName, nameAr: p.menuNameAr })}
              </Link>{' '}
              ({localName({ name: p.sectionName, nameAr: p.sectionNameAr })})
            </span>
          ))}
        </p>
      )}
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <form onSubmit={submit} noValidate>
          <fieldset disabled={!editable} className="grid min-w-0 gap-5">
            <Basics existing={item} />
            <Details groups={groups} itemId={item?.id} />
            <div className="sticky bottom-0 z-10 flex flex-wrap items-center gap-4 border-t border-line bg-canvas py-3">
              {editable && (
                <Button type="submit" size="lg" busy={create.isPending || update.isPending}>
                  {t('items.save')}
                </Button>
              )}
              {errorCount > 0 && (
                <p role="alert" className="text-danger">
                  {t('items.fix', { count: errorCount })}
                </p>
              )}
              {error && (
                <p role="alert" className="text-danger">
                  {errorText(error)}{' '}
                  {typeof error.details.about === 'string' ? `(${error.details.about})` : ''}
                </p>
              )}
            </div>
          </fieldset>
        </form>
        <aside className="xl:sticky xl:top-6">
          <Preview groups={groups} />
        </aside>
      </div>
    </FormProvider>
  )
}

function Preview({ groups }: { groups: OptionGroup[] }) {
  const values = useWatch<Values>()
  return (
    <PhonePreview
      item={{
        name: values.name ?? '',
        nameAr: values.nameAr,
        description: values.description,
        descriptionAr: values.descriptionAr,
        priceFils: values.priceFils ?? null,
        soldBy: values.soldBy ?? 'portion',
        imageFileId: values.picture?.fileId ?? null,
        allergens: values.allergens ?? [],
        diets: values.diets ?? [],
        containsAlcohol: Boolean(values.containsAlcohol) || values.type === 'alcohol',
        containsPork: Boolean(values.containsPork),
        calories: values.calories ?? null,
        groups: (values.groupIds ?? []).flatMap((id) => groups.find((g) => g.id === id) ?? []),
      }}
    />
  )
}

/** What the menu rules of Abu Dhabi and Dubai ask of a dish, beyond calories. */
function MenuLawFields() {
  const t = useT('catalog')
  const form = useFormContext<Values>()
  const diets = useWatch({ control: form.control, name: 'diets' })
  const evidence = useWatch({ control: form.control, name: 'calorieEvidenceFileId' })
  const approval = useWatch({ control: form.control, name: 'healthyApproval' })
  const nutriMark = useWatch({ control: form.control, name: 'nutriMark' })
  const set = { shouldDirty: true }
  return (
    <>
      <FilePicker
        label={t('field.calorieEvidence')}
        value={evidence ? [evidence] : []}
        onChange={(ids) => form.setValue('calorieEvidenceFileId', ids.at(-1) ?? null, set)}
      />
      <SelectField
        label={t('field.nutriMark')}
        value={nutriMark ?? ''}
        onChange={(e) =>
          form.setValue('nutriMark', e.target.value ? NutriMark.parse(e.target.value) : null, set)
        }
        options={[
          { value: '', label: t('nutri.none') },
          ...NutriMark.options.map((value) => ({ value, label: value.toUpperCase() })),
        ]}
      />
      {diets?.includes('healthy') && (
        <>
          <TextField
            type="date"
            label={t('field.healthyApprovedOn')}
            hint={t('field.healthyApprovedOn_hint')}
            value={approval?.on ?? ''}
            onChange={(e) =>
              form.setValue(
                'healthyApproval',
                e.target.value ? { on: e.target.value, reference: approval?.reference ?? '' } : null,
                set,
              )
            }
          />
          {approval && (
            <TextField
              label={t('field.healthyReference')}
              value={approval.reference ?? ''}
              onChange={(e) =>
                form.setValue('healthyApproval', { ...approval, reference: e.target.value }, set)
              }
            />
          )}
        </>
      )}
    </>
  )
}

/** Which of the allergens have to be declared, so nobody leaves one out thinking it is optional. */
function AllergenLaw() {
  const t = useT('catalog')
  const rules = useApi(catalogApi.allergenRules)
  if (!rules.data) return null
  const list = (codes: readonly string[]) => codes.map((a) => t(`allergen.${a}`)).join(t('recipe.comma'))
  return (
    <p className="text-sm text-ink-soft">
      {t('field.allergens_mandatory', { list: list(rules.data.mandatory) })}{' '}
      {t('field.allergens_other', { list: list(rules.data.other) })}
    </p>
  )
}

/** The few things every dish needs. */
function Basics({ existing }: { existing: ItemDetail | null }) {
  const t = useT('catalog')
  const options = useMenuOptions()
  const localName = useLocalName()
  const { me, can } = useSession()
  const form = useFormContext<Values>()
  const { errors } = form.formState
  const soldBy = useWatch({ control: form.control, name: 'soldBy' })
  const priceUnit = useWatch({ control: form.control, name: 'priceUnit' })
  const marketPrice = useWatch({ control: form.control, name: 'marketPrice' })
  const per100 = soldBy === 'weight' && priceUnit === '100g'
  const brandId = useWatch({ control: form.control, name: 'brandId' })
  const [library, setLibrary] = useState(false)
  // The price stays the venue's own. The allergens have to be confirmed again.
  const fill = (dish: LibraryPrefill) => {
    const options = { shouldDirty: true }
    form.setValue('name', dish.name, options)
    form.setValue('nameAr', dish.nameAr, options)
    form.setValue('description', dish.description, options)
    form.setValue('descriptionAr', dish.descriptionAr, options)
    form.setValue('type', dish.type, options)
    form.setValue('prepArea', dish.prepArea, options)
    form.setValue('prepMinutes', dish.prepMinutes, options)
    form.setValue('calories', dish.calories, options)
    form.setValue('allergens', dish.allergens, options)
    form.setValue('diets', dish.diets, options)
    form.setValue('tags', dish.tags, options)
    form.setValue('containsPork', dish.containsPork, options)
    form.setValue('containsAlcohol', dish.containsAlcohol, options)
    form.setValue('allergensConfirmed', false, options)
    // A dish without a photo leaves whatever picture the form already has.
    if (dish.fileId && dish.pictureOrigin) {
      form.setValue(
        'picture',
        { fileId: dish.fileId, origin: dish.pictureOrigin, credit: dish.pictureCredit },
        options,
      )
    }
  }
  const priceLocked = !can('catalog.manage_prices')
  return (
    <Card>
      <div className="grid gap-4">
        {library && <LibraryPicker brandId={brandId} onClose={() => setLibrary(false)} onPicked={fill} />}
        <Controller
          control={form.control}
          name="picture"
          render={({ field }) => (
            <PictureField
              value={field.value}
              onChange={field.onChange}
              {...(can('catalog.manage_menu') ? { onLibrary: () => setLibrary(true) } : {})}
              error={errors.picture?.credit?.message}
            />
          )}
        />
        <div className="grid gap-4 md:grid-cols-2">
          <TextField
            label={t('field.name')}
            dir="ltr"
            error={errors.name?.message}
            {...form.register('name')}
          />
          <TextField
            label={t('field.nameAr')}
            dir="rtl"
            lang="ar"
            error={errors.nameAr?.message}
            {...form.register('nameAr')}
          />
          {soldBy !== 'open' && !marketPrice && (
            <Controller
              control={form.control}
              name="priceFils"
              render={({ field }) => (
                <MoneyField
                  label={
                    per100
                      ? t('field.price_100g')
                      : soldBy === 'weight'
                        ? t('field.price_kg')
                        : t('field.price')
                  }
                  hint={priceLocked ? t('items.price_locked') : t('field.price_hint')}
                  error={errors.priceFils?.message}
                  // Stored per kilogram; typed per 100 g where the dish is priced so.
                  value={field.value == null ? null : per100 ? Math.round(field.value / 10) : field.value}
                  onChange={(next) => field.onChange(next == null || !per100 ? next : next * 10)}
                  disabled={priceLocked}
                />
              )}
            />
          )}
          {soldBy !== 'open' && (
            <Controller
              control={form.control}
              name="marketPrice"
              render={({ field }) => (
                <div>
                  <Toggle
                    label={t('field.market')}
                    checked={field.value ?? false}
                    disabled={priceLocked}
                    onChange={(on) => {
                      field.onChange(on)
                      if (on) form.setValue('priceFils', 0, { shouldDirty: true })
                    }}
                  />
                  {field.value && <p className="mt-1 text-sm text-ink-soft">{t('field.market_hint')}</p>}
                </div>
              )}
            />
          )}
          <SelectField
            label={t('field.type')}
            options={options.types}
            {...form.register('type', {
              onChange: (e) => {
                const type = e.target.value as ItemType
                if (existing) return
                // Drinks are usually made at the bar or the coffee machine.
                form.setValue(
                  'prepArea',
                  type === 'drink' || type === 'alcohol' ? 'bar' : type === 'shisha' ? 'shisha' : 'kitchen',
                )
              },
            })}
          />
          <SealedDrinkWarning />
          {me.brands.length > 1 && !existing && (
            <SelectField
              label={t('field.brand')}
              options={me.brands.map((b) => ({ value: b.id, label: localName(b) }))}
              {...form.register('brandId')}
            />
          )}
        </div>
        <Controller
          control={form.control}
          name="allergens"
          render={({ field }) => (
            <ChipGroup
              label={t('field.allergens')}
              options={options.allergens}
              value={field.value}
              onChange={(v) => {
                field.onChange(v)
                form.setValue('allergensConfirmed', false)
              }}
            />
          )}
        />
        {existing && <RecipeAllergens itemId={existing.id} />}
        <div className="flex flex-wrap gap-x-8 gap-y-2">
          <Controller
            control={form.control}
            name="containsPork"
            render={({ field }) => (
              <Toggle label={t('field.pork')} checked={field.value} onChange={field.onChange} />
            )}
          />
          <Controller
            control={form.control}
            name="forChildren"
            render={({ field }) => (
              <Toggle
                label={t('field.for_children')}
                checked={field.value ?? false}
                onChange={field.onChange}
              />
            )}
          />
          <Controller
            control={form.control}
            name="containsAlcohol"
            render={({ field }) => (
              <Toggle label={t('field.alcohol')} checked={field.value} onChange={field.onChange} />
            )}
          />
        </div>
        <AllergenLaw />
        <Controller
          control={form.control}
          name="allergensConfirmed"
          render={({ field }) => (
            <div className="rounded-card border border-line bg-sunken px-4 py-2">
              <Toggle
                label={t('field.confirmed')}
                hint={t('field.confirmed_hint')}
                checked={field.value}
                onChange={field.onChange}
              />
            </div>
          )}
        />
      </div>
    </Card>
  )
}

/** What the recipe contains and the menu does not say. Somebody allergic to it would order the dish without a warning. */
function RecipeAllergens({ itemId }: { itemId: string }) {
  const t = useT('catalog')
  const { can } = useSession()
  const form = useFormContext<Values>()
  const marked = useWatch({ control: form.control, name: 'allergens' }) ?? []
  const recipe = useApi(stockApi.recipe, {
    params: { kind: 'item', id: itemId },
    enabled: can('stock.view'),
    live: ['stock'],
  })
  const missing = (recipe.data?.allergens ?? []).filter((a) => !marked.includes(a))
  if (missing.length === 0) return null
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-card bg-danger-soft px-4 py-3 text-danger"
    >
      <p>
        {t('recipe.unmarked', { allergens: missing.map((a) => t(`allergen.${a}`)).join(t('recipe.comma')) })}
      </p>
      <Button
        variant="secondary"
        onClick={() => {
          form.setValue('allergens', [...marked, ...missing], { shouldDirty: true })
          form.setValue('allergensConfirmed', false)
        }}
      >
        {t('recipe.mark')}
      </Button>
    </div>
  )
}

/** A part of the form that stays folded until wanted. It opens by itself when something in it needs attention. */
function Fold({
  title,
  summary,
  invalid,
  children,
}: {
  title: string
  summary?: string
  invalid?: boolean
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  return (
    <details
      open={open || invalid}
      onToggle={(e) => setOpen(e.currentTarget.open)}
      className="rounded-card border border-line bg-surface"
    >
      <summary className="flex min-h-14 cursor-pointer flex-wrap items-center gap-x-3 px-5 py-3 font-semibold">
        {title}
        {summary && <span className="text-sm font-normal text-ink-soft">{summary}</span>}
      </summary>
      <div className="grid gap-4 border-t border-line p-5">{children}</div>
    </details>
  )
}

function Details({ groups, itemId }: { groups: OptionGroup[]; itemId: string | undefined }) {
  const t = useT('catalog')
  const localName = useLocalName()
  const options = useMenuOptions()
  const tagLabel = useTagLabel()
  const { me } = useSession()
  const form = useFormContext<Values>()
  const { errors } = form.formState
  const groupIds = useWatch({ control: form.control, name: 'groupIds' })
  const stepCount = useWatch({ control: form.control, name: 'comboSteps' }).length
  const tags = useWatch({ control: form.control, name: 'tags' })
  const [tag, setTag] = useState('')
  const [newGroup, setNewGroup] = useState(false)
  const addTag = () => {
    const value = tag
      .trim()
      .toLowerCase()
      .replace(/[\s-]+/g, '_')
    if (/^[a-z][a-z_]{1,39}$/.test(value) && !tags.includes(value)) form.setValue('tags', [...tags, value])
    setTag('')
  }
  const chosen = groupIds.flatMap((id) => groups.find((g) => g.id === id) ?? [])
  const soldBy = useWatch({ control: form.control, name: 'soldBy' })
  return (
    <>
      <Fold title={t('part.menu')} invalid={Boolean(errors.dishNumber || errors.proteinG)}>
        <DishFactsFields />
      </Fold>
      <Fold title={t('part.description')}>
        <TextArea label={t('field.description')} dir="ltr" {...form.register('description')} />
        <TextArea label={t('field.descriptionAr')} dir="rtl" lang="ar" {...form.register('descriptionAr')} />
        {itemId && (
          <DescribeDish
            itemId={itemId}
            onUse={(text) => {
              form.setValue('description', text.description, { shouldDirty: true })
              form.setValue('descriptionAr', text.descriptionAr, { shouldDirty: true })
            }}
          />
        )}
      </Fold>
      <Fold
        title={t('part.options')}
        summary={chosen.map(localName).join(', ')}
        invalid={Boolean(errors.groupIds)}
      >
        <p className="text-ink-soft">{t('part.options_hint')}</p>
        {groups.length > 0 && (
          <Controller
            control={form.control}
            name="groupIds"
            render={({ field }) => (
              <ChipGroup
                label={t('part.options_asked')}
                options={groups.map((g) => ({
                  value: g.id,
                  label: `${localName(g)} (${g.options.map(localName).slice(0, 3).join(', ')}${g.options.length > 3 ? '…' : ''})`,
                }))}
                value={field.value}
                onChange={field.onChange}
              />
            )}
          />
        )}
        <Button
          variant="secondary"
          className="justify-self-start"
          icon={<Plus className="size-4" aria-hidden />}
          onClick={() => setNewGroup(true)}
        >
          {t('groups.new')}
        </Button>
        {newGroup && (
          <GroupDialog
            group={null}
            onClose={() => setNewGroup(false)}
            onSaved={(id) => form.setValue('groupIds', [...form.getValues('groupIds'), id])}
          />
        )}
      </Fold>
      <Fold
        title={t('part.set')}
        summary={stepCount ? t('part.steps', { count: stepCount }) : ''}
        invalid={Boolean(errors.comboSteps)}
      >
        <Steps itemId={itemId} />
      </Fold>
      <Fold
        title={t('part.food')}
        invalid={Boolean(
          errors.calories ||
            errors.minAge ||
            errors.tags ||
            errors.portionGrams ||
            errors.pieces ||
            errors.serves,
        )}
      >
        <Controller
          control={form.control}
          name="diets"
          render={({ field }) => (
            <ChipGroup
              label={t('field.diets')}
              options={options.diets}
              value={field.value}
              onChange={field.onChange}
            />
          )}
        />
        <div className="grid gap-2">
          <ChipGroup
            label={t('field.tags')}
            options={[...new Set<string>([...COMMON_TAGS, ...tags])].map((value) => ({
              value,
              label: tagLabel(value),
            }))}
            value={tags}
            onChange={(v) => form.setValue('tags', v)}
          />
          <p className="text-sm text-ink-soft">{t('field.tags_hint')}</p>
          <div className="flex items-end gap-2">
            <TextField
              label={t('field.other_tag')}
              dir="ltr"
              value={tag}
              onChange={(e) => setTag(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return
                e.preventDefault()
                addTag()
              }}
            />
            <Button variant="secondary" onClick={addTag}>
              {t('common:add')}
            </Button>
          </div>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <TextField
            label={t('field.calories')}
            hint={t('field.calories_hint')}
            type="number"
            min={0}
            dir="ltr"
            error={errors.calories?.message}
            {...form.register('calories', numberOrNull)}
          />
          <SelectField
            label={t('field.calorieMethod')}
            hint={t('field.calorieMethod_hint')}
            placeholder={t('calorie_method.none')}
            options={CalorieMethod.options.map((m) => ({ value: m, label: t(`calorie_method.${m}`) }))}
            {...form.register('calorieMethod', { setValueAs: (v) => v || null })}
          />
          <MenuLawFields />
          <TextField
            label={t('field.portionGrams')}
            type="number"
            min={1}
            dir="ltr"
            error={errors.portionGrams?.message}
            {...form.register('portionGrams', numberOrNull)}
          />
          <TextField
            label={t('field.pieces')}
            type="number"
            min={1}
            dir="ltr"
            error={errors.pieces?.message}
            {...form.register('pieces', numberOrNull)}
          />
          <TextField
            label={t('field.serves')}
            hint={t('field.serves_hint')}
            type="number"
            min={1}
            dir="ltr"
            error={errors.serves?.message}
            {...form.register('serves', numberOrNull)}
          />
          <Controller
            control={form.control}
            name="sizePhotoFileId"
            render={({ field }) => (
              <ImageUpload
                label={t('field.sizePhoto')}
                value={field.value ?? null}
                onChange={field.onChange}
              />
            )}
          />
          <TextField
            label={t('field.minAge')}
            hint={t('field.minAge_hint')}
            type="number"
            min={1}
            dir="ltr"
            error={errors.minAge?.message}
            {...form.register('minAge', numberOrNull)}
          />
        </div>
      </Fold>
      <Fold title={t('part.kitchen')} invalid={Boolean(errors.prepMinutes || errors.barcode || errors.sku)}>
        <div className="grid gap-4 md:grid-cols-2">
          <SelectField
            label={t('field.prepArea')}
            options={options.prepAreas}
            {...form.register('prepArea')}
          />
          <TextField
            label={t('field.prepMinutes')}
            type="number"
            min={0}
            dir="ltr"
            error={errors.prepMinutes?.message}
            {...form.register('prepMinutes', numberOrNull)}
          />
          <SelectField
            label={t('field.soldBy')}
            options={options.soldBy}
            {...form.register('soldBy', {
              onChange: (e) => {
                if (e.target.value === 'open') form.setValue('priceFils', 0)
              },
            })}
          />
          {soldBy === 'weight' && (
            <SelectField
              label={t('field.price_unit')}
              options={[
                { value: 'kg', label: t('field.per_kg') },
                { value: '100g', label: t('field.per_100g') },
              ]}
              {...form.register('priceUnit')}
            />
          )}
          {soldBy === 'portion' && (
            <TextField
              label={t('field.min_qty')}
              hint={t('field.min_qty_hint')}
              type="number"
              min={1}
              max={50}
              dir="ltr"
              error={errors.minQty?.message}
              {...form.register('minQty', { valueAsNumber: true })}
            />
          )}
          <Controller
            control={form.control}
            name="perPerson"
            render={({ field }) => (
              <Toggle
                label={t('field.per_person')}
                checked={field.value ?? false}
                onChange={field.onChange}
              />
            )}
          />
          <SelectField
            label={t('field.vat')}
            options={(['S', 'Z', 'E', 'O'] as const).map((v) => ({ value: v, label: t(`vat.${v}`) }))}
            {...form.register('vatCategory')}
          />
          <TextField label={t('field.barcode')} dir="ltr" {...form.register('barcode', textOrNull)} />
          <TextField label={t('field.sku')} dir="ltr" {...form.register('sku', textOrNull)} />
        </div>
      </Fold>
      {me.branches.length > 1 && (
        <Fold title={t('part.branches')}>
          <Controller
            control={form.control}
            name="notInBranches"
            render={({ field }) => (
              <ChipGroup
                label={t('part.sold_in')}
                options={me.branches.map((b) => ({ value: b.id, label: localName(b) }))}
                value={me.branches.map((b) => b.id).filter((id) => !field.value.includes(id))}
                onChange={(sold) =>
                  field.onChange(me.branches.map((b) => b.id).filter((id) => !sold.includes(id)))
                }
              />
            )}
          />
        </Fold>
      )}
    </>
  )
}

/** Set menus: steps such as "Starter", each with the dishes to choose from. */
function Steps({ itemId }: { itemId: string | undefined }) {
  const t = useT('catalog')
  const form = useFormContext<Values>()
  const brandId = useWatch({ control: form.control, name: 'brandId' })
  const items = useApi(catalogApi.listItems)
  const steps = useFieldArray({ control: form.control, name: 'comboSteps', keyName: 'key' })
  const dishes = (items.data ?? []).filter(
    (i) => i.brandId === brandId && i.status === 'active' && i.soldBy === 'portion' && i.id !== itemId,
  )
  return (
    <>
      <p className="text-ink-soft">{t('part.set_hint')}</p>
      {steps.fields.map((step, index) => (
        <Step key={step.key} index={index} dishes={dishes} onRemove={() => steps.remove(index)} />
      ))}
      <Button
        variant="secondary"
        className="justify-self-start"
        icon={<Plus className="size-4" aria-hidden />}
        onClick={() => steps.append({ id: newId(), name: '', nameAr: '', min: 1, max: 1, choices: [] })}
      >
        {t('step.add')}
      </Button>
    </>
  )
}

function Step({
  index,
  dishes,
  onRemove,
}: {
  index: number
  dishes: { id: string; name: string; nameAr: string | null }[]
  onRemove: () => void
}) {
  const t = useT('catalog')
  const localName = useLocalName()
  const form = useFormContext<Values>()
  const errors = form.formState.errors.comboSteps?.[index]
  const choices = useWatch({ control: form.control, name: `comboSteps.${index}.choices` })
  const set = (next: typeof choices) => form.setValue(`comboSteps.${index}.choices`, next)
  const n = index + 1
  const number = { setValueAs: (v: unknown) => Number(v) || 0 }
  return (
    <fieldset className="grid gap-3 rounded-card border border-line p-3">
      <legend className="px-1 font-medium">{t('step.title', { n })}</legend>
      <div className="grid gap-3 md:grid-cols-[1fr_1fr_6rem_6rem_auto]">
        <TextField
          label={t('step.name', { n })}
          dir="ltr"
          error={errors?.name?.message}
          {...form.register(`comboSteps.${index}.name`)}
        />
        <TextField
          label={t('step.nameAr', { n })}
          dir="rtl"
          lang="ar"
          {...form.register(`comboSteps.${index}.nameAr`)}
        />
        <TextField
          label={t('step.min')}
          type="number"
          min={0}
          dir="ltr"
          {...form.register(`comboSteps.${index}.min`, number)}
        />
        <TextField
          label={t('step.max')}
          type="number"
          min={1}
          dir="ltr"
          error={errors?.max?.message}
          {...form.register(`comboSteps.${index}.max`, number)}
        />
        <IconButton label={t('step.remove', { n })} className="self-end" onClick={onRemove}>
          <Trash2 className="size-4" aria-hidden />
        </IconButton>
      </div>
      <ul className="grid gap-2">
        {choices.map((choice, i) => {
          const dish = dishes.find((d) => d.id === choice.itemId)
          const name = dish ? localName(dish) : ''
          return (
            <li key={choice.itemId} className="flex items-end gap-3">
              <span className="min-w-0 flex-1 self-center">{name}</span>
              <div className="w-32">
                <MoneyField
                  label={t('step.surcharge', { name })}
                  hideLabel
                  value={choice.surchargeFils}
                  onChange={(v) =>
                    set(choices.map((c, j) => (j === i ? { ...c, surchargeFils: v ?? 0 } : c)))
                  }
                />
              </div>
              <IconButton
                label={t('step.remove_choice', { name })}
                onClick={() => set(choices.filter((_, j) => j !== i))}
              >
                <X className="size-4" aria-hidden />
              </IconButton>
            </li>
          )
        })}
      </ul>
      {choices.length > 0 && <p className="text-sm text-ink-soft">{t('step.surcharge_hint')}</p>}
      <SelectField
        label={t('step.add_choice', { n })}
        placeholder={t('step.pick')}
        value=""
        error={errors?.choices?.message}
        onChange={(e) => e.target.value && set([...choices, { itemId: e.target.value, surchargeFils: 0 }])}
        options={dishes
          .filter((d) => !choices.some((c) => c.itemId === d.id))
          .map((d) => ({ value: d.id, label: localName(d) }))}
      />
    </fieldset>
  )
}

/** A drink that looks like one sold sealed: excise may then apply to it. */
function SealedDrinkWarning() {
  const t = useT('catalog')
  const [type, name, nameAr] = useWatch({ name: ['type', 'name', 'nameAr'] })
  if (!mayBeSealedDrink({ type, name: name ?? '', nameAr })) return null
  return (
    <p role="status" className="rounded-card border border-line bg-warn-soft p-3 text-sm sm:col-span-2">
      {t('items.excise_sealed')}
    </p>
  )
}
