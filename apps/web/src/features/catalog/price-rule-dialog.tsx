import { catalogApi, floorApi, type ItemType, PriceRuleInput, type PriceRuleRow } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { useState } from 'react'
import { Controller, useWatch } from 'react-hook-form'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useZodForm } from '@/shared/lib/form'
import {
  Button,
  CheckboxField,
  ChipGroup,
  Dialog,
  MoneyField,
  SelectField,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'
import { useMenuOptions } from './options.ts'
import { ScheduleFields } from './schedule-fields.tsx'

const KINDS = ['percent_off', 'amount_off', 'fixed', 'percent_up'] as const

/** A timed offer such as happy hour, or a different price for a branch or channel. */
export function PriceRuleDialog({ rule, onClose }: { rule: PriceRuleRow | null; onClose: () => void }) {
  const t = useT('catalog')
  const toast = useToast()
  const errorText = useErrorText('catalog')
  const localName = useLocalName()
  const options = useMenuOptions()
  const { me } = useSession()
  const items = useApi(catalogApi.listItems)
  const [search, setSearch] = useState('')
  const plan = useApi(floorApi.getPlan)
  const areas = plan.data?.areas ?? []
  const [groups, setGroups] = useState(() => rule?.guestTags.join(', ') ?? '')
  const [id] = useState(() => rule?.id ?? newId())
  const refreshes = [catalogApi.listPriceRules, catalogApi.priceHistory]
  const save = useAction(catalogApi.savePriceRule, {
    refreshes,
    onDone: () => {
      toast('done', t('common:saved'))
      onClose()
    },
  })
  const end = useAction(catalogApi.archivePriceRule, { refreshes, onDone: onClose })
  const form = useZodForm(PriceRuleInput, 'catalog', {
    name: rule?.name ?? '',
    nameAr: rule?.nameAr ?? '',
    itemIds: rule?.itemIds ?? [],
    sectionIds: rule?.sectionIds ?? [],
    itemTypes: rule?.itemTypes ?? [],
    excludeItemIds: rule?.excludeItemIds ?? [],
    branchIds: rule?.branchIds ?? null,
    channels: rule?.channels ?? [],
    areaIds: rule?.areaIds ?? null,
    guestTags: rule?.guestTags ?? [],
    schedule: rule?.schedule ?? null,
    kind: rule?.kind ?? 'percent_off',
    value: rule?.value ?? 0,
    priority: rule?.priority ?? 0,
  })
  const { errors } = form.formState
  const kind = useWatch({ control: form.control, name: 'kind' })
  // A timed offer beats a standing branch or channel price.
  const submit = form.handleSubmit((body) =>
    save.mutate({ params: { id }, body: { ...body, priority: body.schedule ? 10 : 0 } }),
  )
  const query = search.trim().toLowerCase()
  const error = save.error ?? end.error
  return (
    <Dialog
      open
      onClose={onClose}
      kind="panel"
      title={rule ? t('offers.edit') : t('offers.new')}
      footer={
        <>
          {rule?.status === 'active' && (
            <Button variant="quiet" busy={end.isPending} onClick={() => end.mutate({ params: { id } })}>
              {t('offers.end')}
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          <Button busy={save.isPending} onClick={submit}>
            {t('offers.save')}
          </Button>
        </>
      }
    >
      <form onSubmit={submit} noValidate className="grid gap-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField
            label={t('field.name')}
            dir="ltr"
            placeholder={t('offers.example')}
            error={errors.name?.message}
            {...form.register('name')}
          />
          <TextField label={t('field.nameAr')} dir="rtl" lang="ar" {...form.register('nameAr')} />
          <SelectField
            label={t('offers.kind')}
            options={KINDS.map((k) => ({ value: k, label: t(`offers.kind.${k}`) }))}
            {...form.register('kind', { onChange: () => form.setValue('value', 0) })}
          />
          <Controller
            control={form.control}
            name="value"
            render={({ field }) =>
              kind.startsWith('percent') ? (
                <TextField
                  label={t('offers.percent')}
                  type="number"
                  min={0}
                  max={100}
                  dir="ltr"
                  error={errors.value?.message}
                  value={field.value ? field.value / 100 : ''}
                  onChange={(e) => field.onChange(Math.round(Number(e.target.value) * 100))}
                />
              ) : (
                <MoneyField
                  label={kind === 'fixed' ? t('offers.new_price') : t('offers.amount')}
                  value={field.value}
                  onChange={(v) => field.onChange(v ?? 0)}
                />
              )
            }
          />
        </div>
        <fieldset className="grid gap-3">
          <legend className="mb-2 font-semibold">{t('offers.covers')}</legend>
          <Controller
            control={form.control}
            name="itemTypes"
            render={({ field }) => (
              <ChipGroup
                label={t('offers.all_of_type')}
                options={options.types}
                value={field.value}
                onChange={(v) => field.onChange(v as ItemType[])}
              />
            )}
          />
          <Controller
            control={form.control}
            name="itemIds"
            render={({ field }) => (
              <div className="grid gap-2">
                <TextField
                  label={t('offers.or_items')}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                <ul className="max-h-48 overflow-y-auto rounded-control border border-line px-3 py-1">
                  {(items.data ?? [])
                    .filter(
                      (i) =>
                        i.status === 'active' && `${i.name} ${i.nameAr ?? ''}`.toLowerCase().includes(query),
                    )
                    .map((i) => (
                      <li key={i.id}>
                        <CheckboxField
                          label={localName(i)}
                          checked={field.value.includes(i.id)}
                          onChange={(on) =>
                            field.onChange(
                              on ? [...field.value, i.id] : field.value.filter((x) => x !== i.id),
                            )
                          }
                        />
                      </li>
                    ))}
                </ul>
              </div>
            )}
          />
          <Controller
            control={form.control}
            name="excludeItemIds"
            render={({ field }) => (
              <details>
                <summary className="min-h-11 cursor-pointer py-2.5 font-medium">
                  {t('offers.except', { count: field.value?.length ?? 0 })}
                </summary>
                <ul className="max-h-48 overflow-y-auto rounded-control border border-line px-3 py-1">
                  {(items.data ?? [])
                    .filter((i) => i.status === 'active')
                    .map((i) => (
                      <li key={i.id}>
                        <CheckboxField
                          label={localName(i)}
                          checked={field.value?.includes(i.id) ?? false}
                          onChange={(on) =>
                            field.onChange(
                              on
                                ? [...(field.value ?? []), i.id]
                                : (field.value ?? []).filter((x) => x !== i.id),
                            )
                          }
                        />
                      </li>
                    ))}
                </ul>
              </details>
            )}
          />
          {errors.itemIds && (
            <p role="alert" className="text-sm text-danger">
              {t('validation.rule_covers_nothing')}
            </p>
          )}
        </fieldset>
        {me.branches.length > 1 && (
          <Controller
            control={form.control}
            name="branchIds"
            render={({ field }) => (
              <div className="grid gap-1.5">
                <ChipGroup
                  label={t('offers.branches')}
                  options={me.branches.map((b) => ({ value: b.id, label: localName(b) }))}
                  value={field.value ?? []}
                  onChange={(v) => field.onChange(v.length ? v : null)}
                />
                <p className="text-sm text-ink-soft">{t('offers.branches_hint')}</p>
              </div>
            )}
          />
        )}
        <Controller
          control={form.control}
          name="channels"
          render={({ field }) => (
            <div className="grid gap-1.5">
              <ChipGroup
                label={t('menus.channels')}
                options={options.channels}
                value={field.value}
                onChange={field.onChange}
              />
              <p className="text-sm text-ink-soft">{t('menus.channels_hint')}</p>
            </div>
          )}
        />
        {areas.length > 0 && (
          <Controller
            control={form.control}
            name="areaIds"
            render={({ field }) => (
              <div className="grid gap-1.5">
                <ChipGroup
                  label={t('offers.areas')}
                  options={areas.map((a) => ({ value: a.id, label: localName(a) }))}
                  value={field.value ?? []}
                  onChange={(v) => field.onChange(v.length ? v : null)}
                />
                <p className="text-sm text-ink-soft">{t('offers.areas_hint')}</p>
              </div>
            )}
          />
        )}
        <TextField
          label={t('offers.guest_groups')}
          hint={t('offers.guest_groups_hint')}
          value={groups}
          onChange={(e) => {
            setGroups(e.target.value)
            form.setValue(
              'guestTags',
              e.target.value
                .split(/[,،]/)
                .map((g) => g.trim())
                .filter(Boolean),
            )
          }}
        />
        <Controller
          control={form.control}
          name="schedule"
          render={({ field }) => (
            <ScheduleFields
              value={field.value ? { ...field.value, days: field.value.days ?? [] } : null}
              onChange={field.onChange}
            />
          )}
        />
        <p className="text-sm text-ink-soft">{t('offers.cutoff')}</p>
        {error && (
          <p role="alert" className="text-danger">
            {errorText(error)}
          </p>
        )}
      </form>
    </Dialog>
  )
}
