import type { MealPeriod } from '@mubinflow/contracts'
import { Plus, Trash2 } from 'lucide-react'
import { useT } from '@/shared/i18n'
import { Button, ChipGroup, TextField } from '@/shared/ui'

const DAYS = [1, 2, 3, 4, 5, 6, 0]
const NEW: MealPeriod = { name: '', nameAr: '', days: [], from: '18:00', to: '22:00', stayMinutes: null }

/** The sittings of a normal week, or of special dates. */
export function Periods({
  value,
  onChange,
}: {
  value: MealPeriod[]
  onChange: (next: MealPeriod[]) => void
}) {
  const t = useT('reservations')
  const set = (i: number, change: Partial<MealPeriod>) =>
    onChange(value.map((p, at) => (at === i ? { ...p, ...change } : p)))
  return (
    <div className="grid gap-4">
      {value.map((period, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: sittings have no id and are only added and removed at the end
        <fieldset key={i} className="grid gap-3 rounded-card border border-line p-4">
          <legend className="sr-only">{period.name || t('rules.sitting')}</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField
              label={t('rules.sitting_name')}
              value={period.name}
              onChange={(e) => set(i, { name: e.target.value })}
            />
            <TextField
              label={t('rules.sitting_name_ar')}
              dir="rtl"
              lang="ar"
              value={period.nameAr}
              onChange={(e) => set(i, { nameAr: e.target.value })}
            />
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <TextField
              label={t('rules.from')}
              type="time"
              value={period.from}
              onChange={(e) => set(i, { from: e.target.value })}
            />
            <TextField
              label={t('rules.to')}
              type="time"
              value={period.to}
              onChange={(e) => set(i, { to: e.target.value })}
            />
            <TextField
              label={t('rules.stay_here')}
              inputMode="numeric"
              dir="ltr"
              placeholder={t('rules.stay_by_size')}
              value={period.stayMinutes ?? ''}
              onChange={(e) => set(i, { stayMinutes: Number(e.target.value.replace(/\D/g, '')) || null })}
            />
          </div>
          <ChipGroup
            label={t('rules.days')}
            value={period.days.map(String)}
            onChange={(days) => set(i, { days: days.map(Number) })}
            options={DAYS.map((d) => ({ value: String(d), label: t(`day.${d}`) }))}
          />
          <div>
            <Button
              variant="quiet"
              size="sm"
              icon={<Trash2 className="size-4" aria-hidden />}
              onClick={() => onChange(value.filter((_, at) => at !== i))}
            >
              {t('rules.remove_sitting')}
            </Button>
          </div>
        </fieldset>
      ))}
      <div>
        <Button
          variant="secondary"
          icon={<Plus className="size-4" aria-hidden />}
          onClick={() => onChange([...value, NEW])}
        >
          {t('rules.add_sitting')}
        </Button>
      </div>
    </div>
  )
}
