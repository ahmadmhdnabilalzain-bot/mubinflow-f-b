import { EventInput, type NightEvent } from '@mubinflow/contracts'
import { Controller } from 'react-hook-form'
import { useT } from '@/shared/i18n'
import { useZodForm } from '@/shared/lib/form'
import { Button, CheckboxField, MoneyField, TextField } from '@/shared/ui'

/** A night's date, doors, capacity and prices. */
export function EventForm({
  start,
  today,
  busy,
  onSave,
}: {
  start?: NightEvent
  today: string
  busy: boolean
  onSave: (input: EventInput) => void
}) {
  const t = useT('nightlife')
  const form = useZodForm(EventInput, 'nightlife', {
    date: start?.date ?? today,
    name: start?.name ?? '',
    nameAr: start?.nameAr ?? '',
    doorsAt: start?.doorsAt ?? '21:00',
    capacity: start?.capacity ?? 100,
    entertainment: start?.entertainment ?? false,
    special: start?.special ?? false,
    ticketed: start?.ticketed ?? false,
    coverFils: start?.coverFils ?? 0,
    creditFils: start?.creditFils ?? 0,
    feeFils: start?.feeFils ?? 0,
    promoFils: start?.promoFils ?? 0,
  })
  const errors = form.formState.errors
  const money = (name: 'coverFils' | 'creditFils' | 'feeFils' | 'promoFils', label: string) => (
    <Controller
      control={form.control}
      name={name}
      render={({ field }) => (
        <MoneyField label={label} value={field.value ?? null} onChange={(v) => field.onChange(v ?? 0)} />
      )}
    />
  )
  const check = (name: 'entertainment' | 'special' | 'ticketed', label: string) => (
    <Controller
      control={form.control}
      name={name}
      render={({ field }) => (
        <CheckboxField label={label} checked={field.value ?? false} onChange={field.onChange} />
      )}
    />
  )
  return (
    <form className="grid gap-4" onSubmit={form.handleSubmit(onSave)} noValidate>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label={t('events.name')} error={errors.name?.message} {...form.register('name')} />
        <TextField label={t('events.name_ar')} dir="rtl" {...form.register('nameAr')} />
        <TextField
          label={t('events.date')}
          type="date"
          error={errors.date?.message}
          {...form.register('date')}
        />
        <TextField
          label={t('events.doors')}
          type="time"
          error={errors.doorsAt?.message}
          {...form.register('doorsAt')}
        />
        <TextField
          label={t('events.capacity')}
          type="number"
          min={1}
          error={errors.capacity?.message}
          {...form.register('capacity', { valueAsNumber: true })}
        />
      </div>
      <div className="grid gap-1">
        {check('entertainment', t('events.entertainment'))}
        {check('special', t('events.special'))}
        {check('ticketed', t('events.ticketed'))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {money('coverFils', t('events.cover'))}
        {money('creditFils', t('events.credit'))}
        {money('feeFils', t('events.fee'))}
        {money('promoFils', t('events.promo'))}
      </div>
      <div>
        <Button type="submit" busy={busy}>
          {t('events.save')}
        </Button>
      </div>
    </form>
  )
}
