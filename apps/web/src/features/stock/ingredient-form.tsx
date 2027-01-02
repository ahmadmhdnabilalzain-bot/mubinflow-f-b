import {
  ALLERGENS,
  INGREDIENT_CATEGORIES,
  type Ingredient,
  type IngredientInput,
  PLASTIC_ITEMS,
  stockApi,
} from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useAction } from '@/shared/api'
import { useT } from '@/shared/i18n'
import {
  Button,
  CheckboxField,
  ChipGroup,
  Dialog,
  IconButton,
  SelectField,
  TextField,
  Toggle,
  useErrorText,
  useToast,
} from '@/shared/ui'
import { QtyField, useUnits } from './units.tsx'

type Base = Ingredient['baseUnit']

/** Adds or changes an ingredient. Only name, type and unit are needed; the rest has sensible answers. */
export function IngredientForm({
  ingredient,
  onClose,
  onSaved,
}: {
  ingredient: Ingredient | null
  onClose: () => void
  onSaved?: (ingredient: Ingredient) => void
}) {
  const t = useT('stock')
  const units = useUnits()
  const toast = useToast()
  const errorText = useErrorText('stock')
  const [id] = useState(() => ingredient?.id ?? newId())
  const [form, setForm] = useState({
    name: ingredient?.name ?? '',
    nameAr: ingredient?.nameAr ?? '',
    category: ingredient?.category ?? ('other' as Ingredient['category']),
    baseUnit: ingredient?.baseUnit ?? ('g' as Base),
    kind: ingredient?.kind ?? ('bought' as Ingredient['kind']),
    stocked: ingredient?.stocked ?? false,
    usable: ingredient ? String(ingredient.usableBp / 100) : '100',
    allergens: (ingredient?.allergens ?? []) as string[],
    storage: ingredient?.storage ?? ('ambient' as Ingredient['storage']),
    shelfLifeDays: ingredient?.shelfLifeDays ? String(ingredient.shelfLifeDays) : '',
    bottleQty: ingredient?.bottleQty ?? null,
    bottleFullG: ingredient?.bottleFullG ?? null,
    bottleTareG: ingredient?.bottleTareG ?? null,
    plasticItem: ingredient?.plasticItem ?? null,
    recycled: ingredient?.recycled ?? false,
    thicknessMicrons: ingredient?.thicknessMicrons ?? null,
    containsPork: ingredient?.containsPork ?? false,
    status: ingredient?.status ?? ('active' as Ingredient['status']),
    packs: (ingredient?.packs ?? []).map((p) => ({ ...p, key: p.id, qty: p.qty as number | null })),
  })
  const [tried, setTried] = useState(false)
  const set = (change: Partial<typeof form>) => setForm((f) => ({ ...f, ...change }))
  const save = useAction(stockApi.saveIngredient, {
    refreshes: [stockApi.list, stockApi.detail, stockApi.choices],
    onDone: (saved) => {
      toast('done', t('common:saved'))
      onSaved?.(saved)
      onClose()
    },
  })
  const usableBp = Math.round(Number(form.usable) * 100)
  const usableOk = usableBp >= 100 && usableBp <= 10_000
  const submit = () => {
    setTried(true)
    if (!form.name.trim() || !usableOk) return
    const body: IngredientInput = {
      ...form,
      usableBp,
      allergens: form.allergens as Ingredient['allergens'],
      shelfLifeDays: form.shelfLifeDays ? Number(form.shelfLifeDays) : null,
      packs: form.packs.flatMap((p) =>
        p.name.trim() && p.qty ? [{ ...(p.id ? { id: p.id } : {}), name: p.name, qty: p.qty }] : [],
      ),
    }
    save.mutate({ params: { id }, body })
  }
  const measure = { baseUnit: form.baseUnit }
  return (
    <Dialog
      open
      onClose={onClose}
      kind="panel"
      title={ingredient ? t('ingredient.edit') : t('ingredient.add')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          <Button busy={save.isPending} onClick={submit}>
            {t('common:save')}
          </Button>
        </>
      }
    >
      <form
        noValidate
        className="grid gap-5"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
        <TextField
          label={t('ingredient.name')}
          value={form.name}
          error={tried && !form.name.trim() ? t('common:validation.required') : undefined}
          onChange={(e) => set({ name: e.target.value })}
        />
        <TextField
          label={t('ingredient.nameAr')}
          dir="rtl"
          lang="ar"
          value={form.nameAr}
          onChange={(e) => set({ nameAr: e.target.value })}
        />
        <div className="grid grid-cols-2 gap-3">
          <SelectField
            label={t('ingredient.category')}
            value={form.category}
            onChange={(e) => set({ category: e.target.value as Ingredient['category'] })}
            options={INGREDIENT_CATEGORIES.map((c) => ({ value: c, label: t(`category.${c}`) }))}
          />
          <SelectField
            label={t('ingredient.unit')}
            value={form.baseUnit}
            onChange={(e) => set({ baseUnit: e.target.value as Base, packs: [], bottleQty: null })}
            options={(['g', 'ml', 'pc'] as const).map((u) => ({ value: u, label: t(`base.${u}`) }))}
          />
        </div>
        <Toggle
          label={t('ingredient.prepared')}
          hint={t('ingredient.prepared_hint')}
          checked={form.kind === 'prepared'}
          onChange={(on) => set({ kind: on ? 'prepared' : 'bought' })}
        />
        {form.kind === 'prepared' && (
          <Toggle
            label={t('ingredient.stocked')}
            hint={t('ingredient.stocked_hint')}
            checked={form.stocked}
            onChange={(stocked) => set({ stocked })}
          />
        )}
        <fieldset className="grid gap-3">
          <legend className="mb-1 font-medium">{t('ingredient.packs')}</legend>
          <p className="text-sm text-ink-soft">{t('ingredient.packs_hint')}</p>
          {form.packs.map((pack, i) => (
            <div key={pack.key} className="grid items-end gap-2 sm:grid-cols-[1fr_1fr_auto]">
              <TextField
                label={t('ingredient.pack_name')}
                placeholder={t('ingredient.pack_example')}
                value={pack.name}
                onChange={(e) =>
                  set({ packs: form.packs.map((p, j) => (j === i ? { ...p, name: e.target.value } : p)) })
                }
              />
              <QtyField
                label={t('ingredient.pack_holds')}
                value={pack.qty}
                units={units(measure)}
                onChange={(qty) => set({ packs: form.packs.map((p, j) => (j === i ? { ...p, qty } : p)) })}
              />
              <IconButton
                label={t('common:delete')}
                onClick={() => set({ packs: form.packs.filter((_, j) => j !== i) })}
              >
                <Trash2 className="size-4.5" aria-hidden />
              </IconButton>
            </div>
          ))}
          <Button
            variant="quiet"
            size="sm"
            className="justify-self-start"
            icon={<Plus className="size-4" aria-hidden />}
            onClick={() => set({ packs: [...form.packs, { key: newId(), id: '', name: '', qty: null }] })}
          >
            {t('ingredient.add_pack')}
          </Button>
        </fieldset>
        <TextField
          label={t('ingredient.usable')}
          hint={t('ingredient.usable_hint')}
          error={tried && !usableOk ? t('ingredient.usable_range') : undefined}
          inputMode="decimal"
          dir="ltr"
          value={form.usable}
          onChange={(e) => set({ usable: e.target.value })}
        />
        <div className="grid grid-cols-2 gap-3">
          <SelectField
            label={t('ingredient.storage')}
            value={form.storage}
            onChange={(e) => set({ storage: e.target.value as Ingredient['storage'] })}
            options={(['ambient', 'chilled', 'frozen'] as const).map((s) => ({
              value: s,
              label: t(`storage.${s}`),
            }))}
          />
          <TextField
            label={t('ingredient.shelf_life')}
            inputMode="numeric"
            dir="ltr"
            value={form.shelfLifeDays}
            onChange={(e) => set({ shelfLifeDays: e.target.value.replace(/\D/g, '') })}
          />
        </div>
        <ChipGroup
          label={t('ingredient.allergens')}
          value={form.allergens}
          onChange={(allergens) => set({ allergens })}
          options={ALLERGENS.map((a) => ({ value: a, label: t(`allergen.${a}`) }))}
        />
        <CheckboxField
          label={t('ingredient.pork')}
          checked={form.containsPork}
          onChange={(containsPork) => set({ containsPork })}
        />
        {form.category === 'alcohol' && (
          <QtyField
            label={t('ingredient.bottle')}
            value={form.bottleQty}
            units={units(measure)}
            onChange={(bottleQty) => set({ bottleQty })}
          />
        )}
        {form.category === 'alcohol' && form.bottleQty !== null && (
          <div className="grid grid-cols-2 gap-3">
            {(['bottleFullG', 'bottleTareG'] as const).map((key) => (
              <TextField
                key={key}
                label={t(`ingredient.${key}`)}
                inputMode="numeric"
                dir="ltr"
                value={form[key] ?? ''}
                onChange={(e) => set({ [key]: Number(e.target.value.replace(/\D/g, '')) || null })}
              />
            ))}
          </div>
        )}
        {form.category === 'packaging' && (
          <>
            <SelectField
              label={t('ingredient.plastic')}
              hint={t('ingredient.plastic_hint')}
              value={form.plasticItem ?? ''}
              onChange={(e) => set({ plasticItem: (e.target.value || null) as Ingredient['plasticItem'] })}
              placeholder={t('ingredient.not_plastic')}
              options={PLASTIC_ITEMS.map((p) => ({ value: p, label: t(`plastic.${p}`) }))}
            />
            {form.plasticItem === 'paper_bag' && (
              <TextField
                label={t('ingredient.microns')}
                inputMode="numeric"
                dir="ltr"
                value={form.thicknessMicrons ?? ''}
                onChange={(e) => set({ thicknessMicrons: Number(e.target.value.replace(/\D/g, '')) || null })}
              />
            )}
            <Toggle
              label={t('ingredient.recycled')}
              checked={form.recycled}
              onChange={(recycled) => set({ recycled })}
            />
          </>
        )}
        {ingredient && (
          <Toggle
            label={t('ingredient.in_use')}
            checked={form.status === 'active'}
            onChange={(on) => set({ status: on ? 'active' : 'archived' })}
          />
        )}
      </form>
    </Dialog>
  )
}
