import { ALLERGENS, catalogApi, englishName, GroupInput, type OptionGroup } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Controller, useFieldArray, useWatch } from 'react-hook-form'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useZodForm } from '@/shared/lib/form'
import {
  Button,
  ChipGroup,
  Dialog,
  IconButton,
  MoneyField,
  SelectField,
  TextField,
  Toggle,
  useErrorText,
  useToast,
} from '@/shared/ui'
import { useMenuOptions } from './options.ts'

const KINDS = ['size', 'choice', 'extra', 'remove'] as const

const blankOption = () => ({
  id: newId(),
  name: '',
  nameAr: '',
  priceFils: 0,
  isDefault: false,
  maxQty: 1,
  addsAllergens: [],
  removesAllergens: [],
  removesTag: null,
  calories: null,
  followGroupId: null,
})

/** A group of sizes, choices, extras or things to leave out, shared by every item that asks it. */
export function GroupDialog({
  group,
  onClose,
  onSaved,
}: {
  group: OptionGroup | null
  onClose: () => void
  onSaved?: (id: string) => void
}) {
  const t = useT('catalog')
  const localName = useLocalName()
  const toast = useToast()
  const errorText = useErrorText('catalog')
  const { can } = useSession()
  const menuOptions = useMenuOptions()
  const [id] = useState(() => group?.id ?? newId())
  const groups = useApi(catalogApi.listGroups)
  // What can be asked inside an option: any other question that asks nothing further itself.
  const inner = [
    { value: '', label: t('groups.then_ask_none') },
    ...(groups.data ?? [])
      .filter((g) => g.id !== id && g.options.every((o) => !o.followGroupId))
      .map((g) => ({ value: g.id, label: localName(g) })),
  ]
  const save = useAction(catalogApi.saveGroup, {
    refreshes: [catalogApi.listGroups, catalogApi.priceHistory],
    onDone: () => {
      toast('done', t('common:saved'))
      onSaved?.(id)
      onClose()
    },
  })
  const archive = useAction(catalogApi.archiveGroup, {
    refreshes: [catalogApi.listGroups],
    onDone: onClose,
  })
  const form = useZodForm(GroupInput, 'catalog', {
    kind: group?.kind ?? 'size',
    name: group ? englishName(group) : '',
    nameAr: group?.nameAr ?? '',
    min: group?.min ?? 1,
    max: group?.max ?? 1,
    allergensChecked: group?.allergensChecked ?? false,
    onMenu: group?.onMenu ?? false,
    spice: group?.spice ?? false,
    options: group?.options.map((o) => ({ ...o, name: englishName(o) })) ?? [blankOption()],
  })
  const rows = useFieldArray({ control: form.control, name: 'options', keyName: 'key' })
  const kind = useWatch({ control: form.control, name: 'kind' })
  const { errors } = form.formState
  const number = { setValueAs: (v: unknown) => Number(v) || 0 }
  const submit = form.handleSubmit((body) => save.mutate({ params: { id }, body }))
  const error = save.error ?? archive.error
  return (
    <Dialog
      open
      onClose={onClose}
      kind="panel"
      title={group ? t('groups.edit') : t('groups.new')}
      footer={
        <>
          {group && group.usedBy === 0 && (
            <Button
              variant="quiet"
              busy={archive.isPending}
              onClick={() => archive.mutate({ params: { id } })}
            >
              {t('groups.remove')}
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          <Button busy={save.isPending} onClick={submit}>
            {t('groups.save')}
          </Button>
        </>
      }
    >
      <form onSubmit={submit} noValidate className="grid gap-4">
        <SelectField
          label={t('groups.kind')}
          hint={t(`kind.${kind}_hint`)}
          options={KINDS.map((k) => ({ value: k, label: t(`kind.${k}`) }))}
          {...form.register('kind')}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField
            label={t('field.name')}
            dir="ltr"
            placeholder={t(`kind.${kind}_example`)}
            error={errors.name?.message}
            {...form.register('name')}
          />
          <TextField label={t('field.nameAr')} dir="rtl" lang="ar" {...form.register('nameAr')} />
          {kind === 'choice' && (
            <TextField
              label={t('groups.min')}
              type="number"
              min={0}
              dir="ltr"
              {...form.register('min', number)}
            />
          )}
          {(kind === 'choice' || kind === 'extra') && (
            <TextField
              label={t('groups.max')}
              type="number"
              min={1}
              dir="ltr"
              error={errors.max?.message}
              {...form.register('max', number)}
            />
          )}
        </div>
        {(kind === 'choice' || kind === 'extra') && (
          <Controller
            control={form.control}
            name="allergensChecked"
            render={({ field }) => (
              <div className="grid gap-1">
                <Toggle
                  label={t('groups.checked')}
                  checked={field.value ?? false}
                  onChange={field.onChange}
                />
                <p className="text-sm text-ink-soft">{t('groups.checked_hint')}</p>
              </div>
            )}
          />
        )}
        {(kind === 'choice' || kind === 'extra') && (
          <Controller
            control={form.control}
            name="onMenu"
            render={({ field }) => (
              <div className="grid gap-1">
                <Toggle
                  label={t('groups.on_menu')}
                  checked={field.value ?? false}
                  onChange={field.onChange}
                />
                <p className="text-sm text-ink-soft">{t('groups.on_menu_hint')}</p>
              </div>
            )}
          />
        )}
        {kind === 'choice' && (
          <Controller
            control={form.control}
            name="spice"
            render={({ field }) => (
              <div className="grid gap-1">
                <Toggle label={t('groups.spice')} checked={field.value ?? false} onChange={field.onChange} />
                <p className="text-sm text-ink-soft">{t('groups.spice_hint')}</p>
              </div>
            )}
          />
        )}
        <h3 className="font-semibold">{t('groups.options')}</h3>
        <ol className="grid gap-3">
          {rows.fields.map((row, i) => (
            <li key={row.key} className="grid gap-3 rounded-card border border-line p-3">
              <div className="grid gap-3 sm:grid-cols-[1fr_1fr_7rem_auto]">
                <TextField
                  label={t('groups.option_name', { n: i + 1 })}
                  dir="ltr"
                  error={errors.options?.[i]?.name?.message}
                  {...form.register(`options.${i}.name`)}
                />
                <TextField
                  label={t('groups.option_nameAr', { n: i + 1 })}
                  dir="rtl"
                  lang="ar"
                  {...form.register(`options.${i}.nameAr`)}
                />
                {kind !== 'remove' && (
                  <Controller
                    control={form.control}
                    name={`options.${i}.priceFils`}
                    render={({ field }) => (
                      <MoneyField
                        label={t('groups.extra_price', { n: i + 1 })}
                        value={field.value}
                        onChange={(v) => field.onChange(v ?? 0)}
                        disabled={!can('catalog.manage_prices')}
                      />
                    )}
                  />
                )}
                <IconButton
                  label={t('groups.remove_option', { n: i + 1 })}
                  className="self-end"
                  disabled={rows.fields.length === 1}
                  onClick={() => rows.remove(i)}
                >
                  <Trash2 className="size-4" aria-hidden />
                </IconButton>
              </div>
              {(kind === 'size' || kind === 'choice') && (
                <Controller
                  control={form.control}
                  name={`options.${i}.isDefault`}
                  render={({ field }) => (
                    <Toggle label={t('groups.default')} checked={field.value} onChange={field.onChange} />
                  )}
                />
              )}
              <details>
                <summary className="cursor-pointer py-1 text-sm font-medium text-brand">
                  {t('groups.more')}
                </summary>
                <div className="grid gap-3 pt-2">
                  {kind === 'remove' ? (
                    <TextField
                      label={t('groups.removes_tag')}
                      hint={t('groups.removes_tag_hint')}
                      dir="ltr"
                      error={errors.options?.[i]?.removesTag?.message}
                      {...form.register(`options.${i}.removesTag`, {
                        setValueAs: (v: string | null) =>
                          v?.trim().toLowerCase().replace(/\s+/g, '_') || null,
                      })}
                    />
                  ) : (
                    <Controller
                      control={form.control}
                      name={`options.${i}.addsAllergens`}
                      render={({ field }) => (
                        <ChipGroup
                          label={t('groups.adds')}
                          options={menuOptions.allergens}
                          value={field.value}
                          onChange={field.onChange}
                        />
                      )}
                    />
                  )}
                  <TextField
                    label={t('groups.calories', { n: i + 1 })}
                    hint={t('groups.calories_hint')}
                    type="number"
                    dir="ltr"
                    error={errors.options?.[i]?.calories?.message}
                    {...form.register(`options.${i}.calories`, {
                      setValueAs: (v: unknown) => (v === '' || v === null ? null : Number(v)),
                    })}
                  />
                  <Controller
                    control={form.control}
                    name={`options.${i}.removesAllergens`}
                    render={({ field }) => (
                      <ChipGroup
                        label={t('groups.removes')}
                        options={menuOptions.allergens}
                        value={field.value}
                        onChange={(v) => field.onChange(v.filter((a) => ALLERGENS.includes(a as never)))}
                      />
                    )}
                  />
                  {kind !== 'remove' && inner.length > 1 && (
                    <SelectField
                      label={t('groups.then_ask')}
                      options={inner}
                      {...form.register(`options.${i}.followGroupId`, {
                        setValueAs: (v: string | null) => v || null,
                      })}
                    />
                  )}
                  {/* A box of six lets one flavour be taken twice. */}
                  {(kind === 'extra' || kind === 'choice') && (
                    <TextField
                      label={t('groups.max_qty')}
                      type="number"
                      min={1}
                      dir="ltr"
                      {...form.register(`options.${i}.maxQty`, number)}
                    />
                  )}
                </div>
              </details>
            </li>
          ))}
        </ol>
        <Button
          variant="secondary"
          icon={<Plus className="size-4" aria-hidden />}
          onClick={() => rows.append(blankOption())}
        >
          {t('groups.add_option')}
        </Button>
        {error && (
          <p role="alert" className="text-danger">
            {errorText(error)}
          </p>
        )}
      </form>
    </Dialog>
  )
}
