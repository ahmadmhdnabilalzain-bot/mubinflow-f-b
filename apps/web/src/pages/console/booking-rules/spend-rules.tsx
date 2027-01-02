import { type BookingRules, catalogApi, floorApi, type SpendRule } from '@mubinflow/contracts'
import { type Fils, newId } from '@mubinflow/core'
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import { useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import {
  Button,
  Card,
  CheckboxField,
  ChipGroup,
  IconButton,
  MoneyField,
  SelectField,
  TextField,
  Toggle,
} from '@/shared/ui'

const WEEK = [0, 1, 2, 3, 4, 5, 6]
const digits = (value: string) => Number(value.replace(/\D/g, '') || 0)

const empty = (): SpendRule => ({
  id: newId(),
  name: '',
  areaIds: [],
  tableIds: [],
  days: [],
  from: null,
  to: null,
  minParty: 1,
  eventNight: 'any',
  minSpendFils: 0,
  depositFils: 0,
  prepay: false,
  perPerson: false,
  feeFils: 0,
  lateCancelHours: 24,
})

/** The items offered on the booking page itself. */
function Extras({ value, onChange }: { value: string[]; onChange: (value: string[]) => void }) {
  const t = useT('reservations')
  const localName = useLocalName()
  const menu = useApi(catalogApi.sellableMenu, { query: { channel: 'table_qr' } })
  if (!menu.data) return null
  return (
    <div className="grid gap-1" data-testid="booking-extras">
      <ChipGroup
        label={t('rules.extras')}
        value={value}
        onChange={(next) => onChange(next.slice(0, 12))}
        options={menu.data.items.map((i) => ({ value: i.id, label: localName(i) }))}
      />
      <p className="text-sm text-ink-soft">{t('rules.extras_hint')}</p>
    </div>
  )
}

/** Choosing a table on the plan, and what a booking costs by table, area, day, time, party and night. */
export function SpendRules({
  rules,
  onChange,
}: {
  rules: BookingRules
  onChange: (change: Partial<BookingRules>) => void
}) {
  const t = useT('reservations')
  const localName = useLocalName()
  const floor = useApi(floorApi.getPlan)
  const list = rules.spend
  const put = (i: number, change: Partial<SpendRule>) =>
    onChange({ spend: list.map((r, at) => (at === i ? { ...r, ...change } : r)) })
  const move = (i: number, by: -1 | 1) => {
    const next = [...list]
    const [rule] = next.splice(i, 1)
    next.splice(i + by, 0, rule as SpendRule)
    onChange({ spend: next })
  }
  return (
    <>
      <Card title={t('rules.plan_title')}>
        <div className="grid gap-4">
          <Toggle
            label={t('rules.pick_table')}
            hint={t('rules.pick_table_hint')}
            checked={rules.pickTable}
            onChange={(pickTable) => onChange({ pickTable })}
          />
          {rules.pickTable && (
            <Toggle
              label={t('rules.offer_better')}
              hint={t('rules.offer_better_hint')}
              checked={rules.offerBetter}
              onChange={(offerBetter) => onChange({ offerBetter })}
            />
          )}
          <Toggle
            label={t('rules.order_ahead')}
            hint={t('rules.order_ahead_hint')}
            checked={rules.orderAhead}
            onChange={(orderAhead) => onChange({ orderAhead })}
          />
          {rules.orderAhead && (
            <>
              <Toggle
                label={t('rules.ahead_shisha')}
                hint={t('rules.ahead_shisha_hint')}
                checked={rules.aheadShisha}
                onChange={(aheadShisha) => onChange({ aheadShisha })}
              />
              <Toggle
                label={t('rules.ahead_alcohol')}
                hint={t('rules.ahead_alcohol_hint')}
                checked={rules.aheadAlcohol}
                onChange={(aheadAlcohol) => onChange({ aheadAlcohol })}
              />
              <Extras value={rules.aheadExtras} onChange={(aheadExtras) => onChange({ aheadExtras })} />
            </>
          )}
          {rules.orderAhead && (
            <TextField
              label={t('rules.ahead_free_hours')}
              hint={t('rules.ahead_free_hours_hint')}
              inputMode="numeric"
              dir="ltr"
              value={rules.aheadFreeHours ?? ''}
              onChange={(e) =>
                onChange({
                  aheadFreeHours: e.target.value.replace(/\D/g, '') === '' ? null : digits(e.target.value),
                })
              }
            />
          )}
          <TextField
            label={t('rules.whatsapp')}
            hint={t('rules.whatsapp_hint')}
            type="tel"
            dir="ltr"
            value={rules.whatsapp}
            onChange={(e) => onChange({ whatsapp: e.target.value })}
          />
          <TextField
            label={t('rules.hold_minutes')}
            hint={t('rules.hold_minutes_hint')}
            inputMode="numeric"
            dir="ltr"
            value={rules.holdMinutes || ''}
            onChange={(e) => onChange({ holdMinutes: digits(e.target.value) })}
          />
        </div>
      </Card>
      <Card title={t('rules.spend_title')}>
        <p className="mb-3 text-ink-soft">{t('rules.spend_hint')}</p>
        <div className="grid gap-4">
          {list.map((r, i) => (
            <section
              key={r.id}
              aria-label={t('rules.spend_rule', { number: i + 1 })}
              className="grid gap-3 rounded-card border border-line p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-semibold">{t('rules.spend_rule', { number: i + 1 })}</h3>
                <div className="flex gap-1">
                  <IconButton label={t('rules.earlier')} disabled={i === 0} onClick={() => move(i, -1)}>
                    <ArrowUp className="size-4" aria-hidden />
                  </IconButton>
                  <IconButton
                    label={t('rules.later')}
                    disabled={i === list.length - 1}
                    onClick={() => move(i, 1)}
                  >
                    <ArrowDown className="size-4" aria-hidden />
                  </IconButton>
                  <IconButton
                    label={t('rules.remove_deposit')}
                    onClick={() => onChange({ spend: list.filter((_, at) => at !== i) })}
                  >
                    <Trash2 className="size-4" aria-hidden />
                  </IconButton>
                </div>
              </div>
              <TextField
                label={t('rules.spend_name')}
                value={r.name}
                onChange={(e) => put(i, { name: e.target.value })}
              />
              {floor.data && (
                <>
                  <ChipGroup
                    label={t('rules.in_areas')}
                    value={r.areaIds}
                    onChange={(areaIds) => put(i, { areaIds })}
                    options={floor.data.areas.map((a) => ({ value: a.id, label: localName(a) }))}
                  />
                  <ChipGroup
                    label={t('rules.at_tables')}
                    value={r.tableIds}
                    onChange={(tableIds) => put(i, { tableIds })}
                    options={floor.data.tables.map((x) => ({ value: x.id, label: x.name }))}
                  />
                </>
              )}
              <ChipGroup
                label={t('rules.days')}
                value={r.days.map(String)}
                onChange={(days) => put(i, { days: days.map(Number).sort() })}
                options={WEEK.map((d) => ({ value: String(d), label: t(`day.${d}`) }))}
              />
              <div className="grid gap-3 sm:grid-cols-2">
                <TextField
                  label={t('rules.from_time')}
                  type="time"
                  value={r.from ?? ''}
                  onChange={(e) => put(i, { from: e.target.value || null })}
                />
                <TextField
                  label={t('rules.to_time')}
                  type="time"
                  value={r.to ?? ''}
                  onChange={(e) => put(i, { to: e.target.value || null })}
                />
                <TextField
                  label={t('rules.from_party')}
                  inputMode="numeric"
                  dir="ltr"
                  value={r.minParty || ''}
                  onChange={(e) => put(i, { minParty: digits(e.target.value) })}
                />
                <SelectField
                  label={t('rules.event_night')}
                  value={r.eventNight}
                  onChange={(e) => put(i, { eventNight: e.target.value as SpendRule['eventNight'] })}
                  options={(['any', 'only', 'never'] as const).map((v) => ({
                    value: v,
                    label: t(`rules.event_night.${v}`),
                  }))}
                />
                <MoneyField
                  label={t('rules.min_spend')}
                  value={r.minSpendFils as Fils}
                  onChange={(v) => put(i, { minSpendFils: v ?? 0 })}
                />
                {!r.prepay && (
                  <MoneyField
                    label={t('rules.deposit_online')}
                    value={r.depositFils as Fils}
                    onChange={(v) => put(i, { depositFils: v ?? 0 })}
                  />
                )}
                <MoneyField
                  label={t('rules.kept_fee')}
                  value={r.feeFils as Fils}
                  onChange={(v) => put(i, { feeFils: v ?? 0 })}
                />
                <TextField
                  label={t('rules.late_cancel')}
                  inputMode="numeric"
                  dir="ltr"
                  value={r.lateCancelHours}
                  onChange={(e) => put(i, { lateCancelHours: digits(e.target.value) })}
                />
              </div>
              <CheckboxField
                label={t('rules.prepay')}
                checked={r.prepay}
                onChange={(prepay) => put(i, { prepay })}
              />
              <CheckboxField
                label={t('rules.per_person')}
                checked={r.perPerson}
                onChange={(perPerson) => put(i, { perPerson })}
              />
            </section>
          ))}
          <div>
            <Button
              variant="secondary"
              icon={<Plus className="size-4" aria-hidden />}
              onClick={() => onChange({ spend: [...list, empty()] })}
            >
              {t('rules.add_spend')}
            </Button>
          </div>
        </div>
      </Card>
    </>
  )
}
