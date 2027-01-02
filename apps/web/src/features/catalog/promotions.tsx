import { catalogApi, PromotionInput, type PromotionKind, type PromotionRow } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { useState } from 'react'
import { Controller, useWatch } from 'react-hook-form'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { useZodForm } from '@/shared/lib/form'
import {
  Badge,
  Button,
  CheckboxField,
  Dialog,
  EmptyState,
  MoneyField,
  QueryView,
  SelectField,
  Table,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'
import { ScheduleFields } from './schedule-fields.tsx'

const KINDS = ['buy_get', 'package', 'coupon'] as const satisfies readonly PromotionKind[]

/** Several dishes, picked from a searchable list. */
function Dishes({
  label,
  value,
  onChange,
  error,
}: {
  label: string
  value: string[]
  onChange: (ids: string[]) => void
  error?: string | undefined
}) {
  const t = useT('catalog')
  const localName = useLocalName()
  const items = useApi(catalogApi.listItems)
  const [search, setSearch] = useState('')
  const query = search.trim().toLowerCase()
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-1 font-semibold">{label}</legend>
      <TextField label={t('common:search')} value={search} onChange={(e) => setSearch(e.target.value)} />
      <ul className="max-h-40 overflow-y-auto rounded-control border border-line px-3 py-1">
        {(items.data ?? [])
          .filter((i) => i.status === 'active' && `${i.name} ${i.nameAr ?? ''}`.toLowerCase().includes(query))
          .map((i) => (
            <li key={i.id}>
              <CheckboxField
                label={localName(i)}
                checked={value.includes(i.id)}
                onChange={(on) => onChange(on ? [...value, i.id] : value.filter((x) => x !== i.id))}
              />
            </li>
          ))}
      </ul>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </fieldset>
  )
}

const whole = (text: string) => (text.trim() === '' ? null : Math.max(1, Math.round(Number(text) || 1)))

export function PromotionDialog({ offer, onClose }: { offer: PromotionRow | null; onClose: () => void }) {
  const t = useT('catalog')
  const toast = useToast()
  const errorText = useErrorText('catalog')
  const [id] = useState(() => offer?.id ?? newId())
  const refreshes = [catalogApi.listPromotions]
  const save = useAction(catalogApi.savePromotion, {
    refreshes,
    onDone: () => {
      toast('done', t('common:saved'))
      onClose()
    },
  })
  const end = useAction(catalogApi.archivePromotion, { refreshes, onDone: onClose })
  const form = useZodForm(PromotionInput, 'catalog', {
    name: offer?.name ?? '',
    nameAr: offer?.nameAr ?? '',
    kind: offer?.kind ?? 'buy_get',
    buyItemIds: offer?.buyItemIds ?? [],
    buyQty: offer?.buyQty ?? 1,
    getItemIds: offer?.getItemIds ?? [],
    getQty: offer?.getQty ?? 1,
    percentOff: offer?.percentOff ?? 10_000,
    amountOff: offer?.amountOff ?? null,
    code: offer?.code ?? null,
    maxPerOrder: offer?.maxPerOrder ?? null,
    maxPerDay: offer?.maxPerDay ?? null,
    maxTotal: offer?.maxTotal ?? null,
    stackable: offer?.stackable ?? false,
    priority: offer?.priority ?? 0,
    branchIds: offer?.branchIds ?? null,
    channels: offer?.channels ?? [],
    schedule: offer?.schedule ?? null,
  })
  const { errors } = form.formState
  const kind = useWatch({ control: form.control, name: 'kind' })
  const submit = form.handleSubmit((body) => save.mutate({ params: { id }, body }))
  const count = (name: 'buyQty' | 'getQty', label: string) => (
    <TextField
      label={label}
      type="number"
      min={1}
      dir="ltr"
      {...form.register(name, { valueAsNumber: true })}
    />
  )
  const cap = (name: 'maxPerOrder' | 'maxPerDay' | 'maxTotal', label: string) => (
    <Controller
      control={form.control}
      name={name}
      render={({ field }) => (
        <TextField
          label={label}
          type="number"
          min={1}
          dir="ltr"
          value={field.value ?? ''}
          onChange={(e) => field.onChange(whole(e.target.value))}
        />
      )}
    />
  )
  const error = save.error ?? end.error
  return (
    <Dialog
      open
      onClose={onClose}
      kind="panel"
      title={offer ? t('offers.edit') : t('promo.new')}
      footer={
        <>
          {offer?.status === 'active' && (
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
            error={errors.name?.message}
            {...form.register('name')}
          />
          <TextField label={t('field.nameAr')} dir="rtl" lang="ar" {...form.register('nameAr')} />
        </div>
        <SelectField
          label={t('offers.kind')}
          options={KINDS.map((k) => ({ value: k, label: t(`promo.kind.${k}`) }))}
          {...form.register('kind')}
        />
        <p className="text-sm text-ink-soft">{t(`promo.hint.${kind}`)}</p>
        {kind !== 'coupon' && (
          <>
            <Controller
              control={form.control}
              name="buyItemIds"
              render={({ field }) => (
                <Dishes
                  label={t(kind === 'package' ? 'promo.package_items' : 'promo.buy_items')}
                  value={field.value}
                  onChange={field.onChange}
                  error={errors.buyItemIds && t('validation.rule_covers_nothing')}
                />
              )}
            />
            {kind === 'buy_get' && count('buyQty', t('promo.buy_qty'))}
          </>
        )}
        <Controller
          control={form.control}
          name="getItemIds"
          render={({ field }) => (
            <Dishes
              label={t(
                kind === 'package'
                  ? 'promo.included_items'
                  : kind === 'coupon'
                    ? 'promo.coupon_items'
                    : 'promo.get_items',
              )}
              value={field.value}
              onChange={field.onChange}
            />
          )}
        />
        {kind !== 'coupon' && count('getQty', t(kind === 'package' ? 'promo.per_head' : 'promo.get_qty'))}
        <div className="grid gap-3 sm:grid-cols-2">
          {kind !== 'package' && (
            <Controller
              control={form.control}
              name="percentOff"
              render={({ field }) => (
                <TextField
                  label={t('promo.percent_off')}
                  type="number"
                  min={0}
                  max={100}
                  dir="ltr"
                  value={field.value / 100}
                  onChange={(e) => field.onChange(Math.round(Number(e.target.value) * 100))}
                />
              )}
            />
          )}
          {kind === 'coupon' && (
            <>
              <Controller
                control={form.control}
                name="amountOff"
                render={({ field }) => (
                  <MoneyField label={t('promo.amount_off')} value={field.value} onChange={field.onChange} />
                )}
              />
              <Controller
                control={form.control}
                name="code"
                render={({ field }) => (
                  <TextField
                    label={t('promo.code')}
                    dir="ltr"
                    error={errors.code && t('validation.code_needed')}
                    value={field.value ?? ''}
                    onChange={(e) => field.onChange(e.target.value || null)}
                  />
                )}
              />
            </>
          )}
        </div>
        <fieldset className="grid gap-3 sm:grid-cols-3">
          <legend className="mb-2 font-semibold">{t('promo.caps')}</legend>
          {cap('maxPerOrder', t('promo.per_order'))}
          {cap('maxPerDay', t('promo.per_day'))}
          {cap('maxTotal', t('promo.total'))}
        </fieldset>
        <Controller
          control={form.control}
          name="stackable"
          render={({ field }) => (
            <CheckboxField label={t('promo.stackable')} checked={field.value} onChange={field.onChange} />
          )}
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
        {error && (
          <p role="alert" className="text-danger">
            {errorText(error)}
          </p>
        )}
      </form>
    </Dialog>
  )
}

export function Promotions({ onOpen }: { onOpen: ((p: PromotionRow) => void) | undefined }) {
  const t = useT('catalog')
  const localName = useLocalName()
  const format = useFormat()
  const offers = useApi(catalogApi.listPromotions, { live: ['catalog'] })
  return (
    <QueryView query={offers}>
      {(all) =>
        all.length === 0 ? (
          <EmptyState title={t('promo.empty')} body={t('promo.empty_body')} />
        ) : (
          <Table<PromotionRow>
            caption={t('prices.promotions')}
            rows={all}
            rowKey={(p) => p.id}
            {...(onOpen ? { onOpen } : {})}
            columns={[
              { key: 'name', header: t('field.name_plain'), cell: localName },
              {
                key: 'what',
                header: t('offers.what'),
                cell: (p) =>
                  `${t(`promo.kind.${p.kind}`)}${p.code ? ` · ${p.code}` : ''}${p.amountOff ? ` · ${format.money(p.amountOff)}` : ''}`,
              },
              { key: 'used', header: t('promo.used'), align: 'end', cell: (p) => format.number(p.used) },
              {
                key: 'state',
                header: t('offers.state'),
                cell: (p) => (
                  <Badge tone={p.status === 'archived' ? 'neutral' : 'good'}>
                    {t(p.status === 'archived' ? 'offers.ended' : 'offers.on')}
                  </Badge>
                ),
              },
            ]}
          />
        )
      }
    </QueryView>
  )
}
