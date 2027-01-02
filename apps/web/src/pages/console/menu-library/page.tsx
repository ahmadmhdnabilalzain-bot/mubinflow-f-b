import {
  type Allergen,
  catalogApi,
  type LibraryAdded,
  type LibraryCard,
  type LibraryDishDetail,
  type LibraryPlan,
  libraryApi,
  stockApi,
} from '@mubinflow/contracts'
import { ChevronLeft } from 'lucide-react'
import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { useSession } from '@/entities/session'
import { useMenuOptions } from '@/features/catalog/options'
import { DishSearch } from '@/features/library/dish-search'
import { type GroupAnswer, GroupChoices, toGroupChoices } from '@/features/library/groups'
import { type Answer, firstAnswer, IngredientQuestions, toChoices } from '@/features/library/ingredients'
import { LibraryPicture } from '@/features/library/picture'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Card,
  CheckboxField,
  ChipGroup,
  LinkButton,
  MoneyField,
  PageHeader,
  SelectField,
  TextField,
  Toggle,
  useErrorText,
} from '@/shared/ui'

/** The choice of a menu that is not made yet. */
const NEW_MENU = 'new'

interface Entry {
  price: number | null
  allergens: Allergen[]
  calories: string
}

export default function LibraryPage() {
  const t = useT('library')
  const localName = useLocalName()
  const { me } = useSession()
  const [params] = useSearchParams()
  const [brandId, setBrand] = useState(params.get('brand') ?? me.brands[0]?.id ?? '')
  const [chosen, setChosen] = useState<Map<string, LibraryCard>>(new Map())
  const [plan, setPlan] = useState<LibraryPlan | null>(null)
  const [done, setDone] = useState<{ result: LibraryAdded; menuId: string } | null>(null)
  const errorText = useErrorText('library')
  const review = useAction(libraryApi.plan, { onDone: setPlan })

  const pick = (dish: LibraryCard) => {
    const next = new Map(chosen)
    if (!next.delete(dish.key)) next.set(dish.key, dish)
    setChosen(next)
  }
  const start = () => {
    setChosen(new Map())
    setPlan(null)
    setDone(null)
  }

  return (
    <>
      <PageHeader title={t('title')} intro={t('intro')} />
      {done ? (
        <Done {...done} onMore={start} />
      ) : plan ? (
        <Review
          brandId={brandId}
          plan={plan}
          onBack={() => setPlan(null)}
          onDone={(result, menuId) => setDone({ result, menuId })}
        />
      ) : (
        <div className="grid gap-4">
          {me.brands.length > 1 && (
            <SelectField
              className="max-w-xs"
              label={t('brand')}
              value={brandId}
              onChange={(e) => {
                setBrand(e.target.value)
                setChosen(new Map())
              }}
              options={me.brands.map((b) => ({ value: b.id, label: localName(b) }))}
            />
          )}
          <DishSearch brandId={brandId} chosen={new Set(chosen.keys())} onPick={pick} />
          {chosen.size > 0 && (
            <div className="sticky bottom-0 z-10 flex flex-wrap items-center gap-3 border-t border-line bg-canvas py-3">
              <p className="font-medium" role="status">
                {t('chosen', { count: chosen.size })}
              </p>
              <span className="flex-1" />
              <Button variant="secondary" onClick={() => setChosen(new Map())}>
                {t('clear')}
              </Button>
              <Button
                size="lg"
                busy={review.isPending}
                onClick={() => review.mutate({ body: { brandId, keys: [...chosen.keys()] } })}
              >
                {t('next')}
              </Button>
              {review.error && (
                <p role="alert" className="w-full text-danger">
                  {errorText(review.error)}
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </>
  )
}

/** Prices, where the dishes go, the facts a person has to confirm and the recipes. One screen, one button. */
function Review({
  brandId,
  plan,
  onBack,
  onDone,
}: {
  brandId: string
  plan: LibraryPlan
  onBack: () => void
  onDone: (result: LibraryAdded, menuId: string) => void
}) {
  const t = useT('library')
  const localName = useLocalName()
  const errorText = useErrorText('library')
  const format = useFormat()
  const catalogError = useErrorText('catalog')
  const { can } = useSession()
  const [params] = useSearchParams()
  const menus = useApi(catalogApi.listMenus, { live: ['catalog'] })
  const own = (menus.data ?? []).filter((m) => m.brandId === brandId && m.status !== 'archived')
  const [menuChoice, setMenu] = useState<string | null>(params.get('menu'))
  // The first menu of the brand is where dishes usually go. A brand without one gets one, or nothing could be sold.
  const menuId = menuChoice ?? own[0]?.id ?? (menus.data ? NEW_MENU : '')
  const createMenu = useAction(catalogApi.createMenu, { refreshes: [catalogApi.listMenus] })
  const menu = own.find((m) => m.id === menuId)
  const sections = useApi(catalogApi.getMenu, { params: { id: menuId }, enabled: Boolean(menu) })
  const [sectionId, setSection] = useState(params.get('section') ?? '')
  const dishes = plan.dishes.filter((d) => d.itemId === null)
  const [entries, setEntries] = useState<Record<string, Entry>>(() =>
    Object.fromEntries(
      dishes.map((d) => [d.key, { price: null, allergens: d.allergens, calories: String(d.calories) }]),
    ),
  )
  const [samePrice, setSamePrice] = useState<number | null>(null)
  const [confirmed, setConfirmed] = useState(false)
  const [recipes, setRecipes] = useState(plan.canAddRecipes)
  const [answers, setAnswers] = useState<Record<string, Answer>>({})
  const [options, setOptions] = useState(plan.groups.length > 0)
  const [groupAnswers, setGroupAnswers] = useState<Record<string, GroupAnswer>>({})
  const add = useAction(libraryApi.add, {
    refreshes: [catalogApi.listItems, catalogApi.listMenus, catalogApi.getMenu, stockApi.list],
  })
  const priced = can('catalog.manage_prices')
  const entry = (d: LibraryDishDetail) => entries[d.key] as Entry
  const set = (key: string, change: Partial<Entry>) =>
    setEntries((all) => ({ ...all, [key]: { ...(all[key] as Entry), ...change } }))

  const unpriced = priced ? dishes.filter((d) => entry(d).price === null).length : 0
  const unanswered = recipes
    ? plan.ingredients.filter((i) => !(answers[i.key] ?? firstAnswer(i, plan.canCreateIngredients)).use)
        .length
    : 0
  const mustConfirm = menu?.status === 'live' && !confirmed
  // Until the menus are here, nobody knows where the dishes would go.
  const blocked = !menus.data || unpriced > 0 || unanswered > 0 || mustConfirm || dishes.length === 0

  const submit = async () => {
    let target = menu ? menuId : null
    if (menuId === NEW_MENU) {
      const main = { brandId, name: 'Main menu', nameAr: 'القائمة الرئيسية' }
      const created = await createMenu
        .mutateAsync({ body: { ...main, channels: [], branchIds: null, schedule: null } })
        .catch(() => null)
      if (!created) return
      // Kept, so that trying again after a refusal does not make another.
      setMenu(created.id)
      target = created.id
    }
    add.mutate(
      {
        body: {
          brandId,
          menuId: target,
          sectionId: menu && sectionId ? sectionId : null,
          confirmed,
          recipes,
          options,
          groups: toGroupChoices(plan.groups, groupAnswers),
          ingredients: recipes ? toChoices(plan.ingredients, answers, plan.canCreateIngredients) : [],
          dishes: dishes.map((d) => ({
            key: d.key,
            priceFils: entry(d).price ?? 0,
            allergens: entry(d).allergens,
            calories: Number(entry(d).calories) || 0,
          })),
        },
      },
      { onSuccess: (result) => onDone(result, target ?? '') },
    )
  }

  return (
    <div className="grid gap-5">
      <Button
        variant="quiet"
        className="justify-self-start"
        icon={<ChevronLeft className="size-4 rtl:-scale-x-100" aria-hidden />}
        onClick={onBack}
      >
        {t('review.back')}
      </Button>
      {dishes.length === 0 && <p role="status">{t('review.all_added')}</p>}
      <Card title={t('review.where')}>
        <div className="grid gap-4 md:grid-cols-2">
          <SelectField
            label={t('review.menu')}
            value={menu || menuId === NEW_MENU ? menuId : ''}
            onChange={(e) => {
              setMenu(e.target.value)
              setSection('')
            }}
            options={[
              ...own.map((m) => ({ value: m.id, label: localName(m) })),
              ...(own.length === 0 ? [{ value: NEW_MENU, label: t('review.new_menu') }] : []),
              { value: '', label: t('review.no_menu') },
            ]}
          />
          {menu && (
            <SelectField
              label={t('review.section')}
              value={sectionId}
              onChange={(e) => setSection(e.target.value)}
              options={[
                { value: '', label: t('review.by_course') },
                ...(sections.data?.sections ?? []).map((s) => ({ value: s.id, label: localName(s) })),
              ]}
            />
          )}
        </div>
      </Card>

      <Card title={t('review.prices')}>
        <div className="grid gap-4">
          {priced && dishes.length > 1 && (
            <div className="flex flex-wrap items-end gap-3 rounded-card bg-sunken p-3">
              <div className="w-48">
                <MoneyField label={t('review.same_price')} value={samePrice} onChange={setSamePrice} />
              </div>
              <Button
                variant="secondary"
                disabled={samePrice === null}
                onClick={() => {
                  for (const d of dishes) if (entry(d).price === null) set(d.key, { price: samePrice })
                }}
              >
                {t('review.fill')}
              </Button>
            </div>
          )}
          {priced && dishes.some((d) => d.typical) && (
            <div className="flex flex-wrap items-center gap-3 rounded-card bg-sunken p-3">
              <p className="min-w-60 flex-1 text-sm">{t('review.typical_about')}</p>
              <Button
                variant="secondary"
                disabled={!dishes.some((d) => d.typical && entry(d).price === null)}
                onClick={() => {
                  for (const d of dishes)
                    if (d.typical && entry(d).price === null) set(d.key, { price: d.typical.priceFils })
                }}
              >
                {t('review.typical_fill')}
              </Button>
            </div>
          )}
          <p className="text-sm text-ink-soft">{t('review.facts_hint')}</p>
          <ul className="grid gap-4">
            {dishes.map((d) => (
              <li key={d.key} className="grid gap-3 border-b border-line pb-4 last:border-0 last:pb-0">
                <div className="flex flex-wrap items-center gap-3">
                  <LibraryPicture pictureKey={d.pictureKey} className="size-16" />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{localName(d)}</p>
                    <p className="flex flex-wrap gap-2">
                      {d.containsPork && <Badge tone="warn">{t('pork')}</Badge>}
                      {d.containsAlcohol && <Badge tone="warn">{t('alcohol')}</Badge>}
                    </p>
                  </div>
                  {priced && (
                    <div className="w-36">
                      <MoneyField
                        // The dish is named for screen readers; on screen it stands right beside the box.
                        label={
                          <>
                            {t('review.price')} <span className="sr-only">{localName(d)}</span>
                          </>
                        }
                        value={entry(d).price}
                        onChange={(price) => set(d.key, { price })}
                      />
                    </div>
                  )}
                </div>
                {d.typical && (
                  <p className="text-sm text-ink-soft">
                    {t(d.typical.ownCosts ? 'review.typical_own' : 'review.typical', {
                      cost: format.money(d.typical.costFils),
                      price: format.money(d.typical.priceFils),
                    })}
                  </p>
                )}
                <Facts dish={d} entry={entry(d)} onChange={(change) => set(d.key, change)} />
              </li>
            ))}
          </ul>
        </div>
      </Card>

      {plan.groups.length > 0 && (
        <Card title={t('groups.title')}>
          <div className="grid gap-4">
            <Toggle
              label={t('groups.add')}
              hint={t('groups.add_hint')}
              checked={options}
              onChange={setOptions}
            />
            {options && (
              <GroupChoices
                groups={plan.groups}
                dishes={dishes}
                answers={groupAnswers}
                priced={priced}
                onChange={(key, answer) => setGroupAnswers((all) => ({ ...all, [key]: answer }))}
              />
            )}
          </div>
        </Card>
      )}

      {plan.canAddRecipes && (
        <Card title={t('ingredients.title')}>
          <div className="grid gap-4">
            <Toggle
              label={t('ingredients.add')}
              hint={t('ingredients.add_hint')}
              checked={recipes}
              onChange={setRecipes}
            />
            {recipes && (
              <IngredientQuestions
                plans={plan.ingredients}
                own={plan.own}
                answers={answers}
                canCreate={plan.canCreateIngredients}
                onChange={(key, answer) => setAnswers((all) => ({ ...all, [key]: answer }))}
              />
            )}
          </div>
        </Card>
      )}

      <div className="sticky bottom-0 z-10 grid gap-3 border-t border-line bg-canvas py-3">
        <CheckboxField label={t('review.confirm')} checked={confirmed} onChange={setConfirmed} />
        <div className="flex flex-wrap items-center gap-3">
          <Button size="lg" busy={add.isPending || createMenu.isPending} disabled={blocked} onClick={submit}>
            {t('review.add', { count: dishes.length })}
          </Button>
          <p className="text-sm text-ink-soft" role="status">
            {unpriced > 0
              ? t('review.needs_price', { count: unpriced })
              : unanswered > 0
                ? t('review.needs_answer', { count: unanswered })
                : mustConfirm
                  ? t('review.needs_confirm')
                  : !confirmed
                    ? t('review.confirm_later')
                    : ''}
          </p>
        </div>
        {createMenu.error && (
          <p role="alert" className="text-danger">
            {catalogError(createMenu.error)}
          </p>
        )}
        {add.error && (
          <p role="alert" className="text-danger">
            {add.error.code.startsWith('publish_') ? catalogError(add.error) : errorText(add.error)}{' '}
            {typeof add.error.details.about === 'string' ? `(${add.error.details.about})` : ''}
          </p>
        )}
      </div>
    </div>
  )
}

/** The allergens and calories of one dish, worked out from the recipe, for a person to check and correct. */
function Facts({
  dish,
  entry,
  onChange,
}: {
  dish: LibraryDishDetail
  entry: Entry
  onChange: (change: Partial<Entry>) => void
}) {
  const t = useT('library')
  const catalog = useT('catalog')
  const localName = useLocalName()
  const options = useMenuOptions()
  const names = entry.allergens.map((a) => catalog(`allergen.${a}`))
  return (
    <details className="rounded-card border border-line">
      <summary className="flex min-h-11 cursor-pointer flex-wrap items-center gap-x-2 px-3 py-2 text-sm">
        <span className="sr-only">{localName(dish)}</span>
        <span className="font-medium">{t('review.allergens')}</span>
        <span>{names.length ? names.join(t('comma')) : t('review.none')}</span>
        <span className="text-ink-soft">{t('review.kcal', { kcal: entry.calories || 0 })}</span>
      </summary>
      <div className="grid gap-3 border-t border-line p-3">
        <ChipGroup
          label={t('review.allergens')}
          options={options.allergens}
          value={entry.allergens}
          onChange={(value) => onChange({ allergens: value as Allergen[] })}
        />
        <TextField
          className="max-w-40"
          label={t('review.calories')}
          type="number"
          min={0}
          dir="ltr"
          value={entry.calories}
          onChange={(e) => onChange({ calories: e.target.value })}
        />
        <p className="text-sm text-ink-soft">
          {localName({ name: dish.description, nameAr: dish.descriptionAr })}
        </p>
      </div>
    </details>
  )
}

function Done({ result, menuId, onMore }: { result: LibraryAdded; menuId: string; onMore: () => void }) {
  const t = useT('library')
  return (
    <Card>
      <div className="grid justify-items-start gap-3" role="status">
        <p className="text-lg font-semibold">{t('done.added', { count: result.added.length })}</p>
        {result.recipes > 0 && <p>{t('done.recipes', { count: result.recipes })}</p>}
        {result.ingredientsCreated > 0 && (
          <p>{t('done.ingredients', { count: result.ingredientsCreated })}</p>
        )}
        {result.incompleteRecipes.length > 0 && (
          <p className="text-warn">{t('done.incomplete', { count: result.incompleteRecipes.length })}</p>
        )}
        {result.skipped.length > 0 && <p>{t('done.skipped', { count: result.skipped.length })}</p>}
        <div className="flex flex-wrap gap-2">
          {menuId ? (
            <LinkButton to={`/menu/menus/${menuId}`}>{t('done.open_menu')}</LinkButton>
          ) : (
            <LinkButton to="/menu/items">{t('done.open_items')}</LinkButton>
          )}
          <Button variant="secondary" onClick={onMore}>
            {t('done.more')}
          </Button>
        </div>
      </div>
    </Card>
  )
}
