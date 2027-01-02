import { BookingRules, type DepositRule, reservationsApi } from '@mubinflow/contracts'
import type { Fils } from '@mubinflow/core'
import { Copy, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { OccasionRules } from '@/features/reservations/occasion-tasks'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import {
  Button,
  Card,
  CheckboxField,
  MoneyField,
  PageHeader,
  QrCode,
  QueryView,
  SelectField,
  TextField,
  Toggle,
  useErrorText,
  useToast,
} from '@/shared/ui'
import { Channels } from './channels.tsx'
import { Periods } from './periods.tsx'
import { SpendRules } from './spend-rules.tsx'

export default function BookingRulesPage() {
  const t = useT('reservations')
  const rules = useApi(reservationsApi.getRules)
  return (
    <>
      <PageHeader title={t('rules.title')} intro={t('rules.intro')} />
      <QueryView query={rules}>{(data) => <Form start={data.rules} url={data.bookingUrl} />}</QueryView>
      <Channels />
    </>
  )
}

/** What a restaurant pastes into its own website. */
const widgetOf = (url: string) =>
  `<iframe src="${url}" title="Book a table" style="width:100%;max-width:480px;height:760px;border:0"></iframe>`

const digits = (value: string) => value.replace(/\D/g, '')

/** A whole number kept as a number; empty shows as empty. */
function NumberField({
  label,
  hint,
  value,
  onChange,
}: {
  label: string
  hint?: string
  value: number | null
  onChange: (n: number | null) => void
}) {
  return (
    <TextField
      label={label}
      hint={hint}
      inputMode="numeric"
      dir="ltr"
      value={value ?? ''}
      onChange={(e) => onChange(digits(e.target.value) === '' ? null : Number(digits(e.target.value)))}
    />
  )
}

function Form({ start, url }: { start: BookingRules; url: string }) {
  const t = useT('reservations')
  const errorText = useErrorText('reservations')
  const toast = useToast()
  const [rules, setRules] = useState(start)
  const [closed, setClosed] = useState('')
  const [problem, setProblem] = useState<string>()
  const set = (change: Partial<BookingRules>) => setRules((r) => ({ ...r, ...change }))
  const save = useAction(reservationsApi.saveRules, {
    refreshes: [reservationsApi.getRules],
    onDone: () => toast('done', t('common:saved')),
  })
  const submit = () => {
    const parsed = BookingRules.safeParse(rules)
    const where = parsed.success ? null : String(parsed.error.issues[0]?.path[0] ?? '')
    setProblem(where === null ? undefined : t('rules.check', { part: t(`rules.part.${where}`) }))
    if (parsed.success) save.mutate({ body: parsed.data })
  }
  const special = (i: number, change: Partial<BookingRules['specialDays'][number]>) =>
    set({ specialDays: rules.specialDays.map((d, at) => (at === i ? { ...d, ...change } : d)) })
  const deposit = (i: number, change: Partial<DepositRule>) =>
    set({ deposits: rules.deposits.map((d, at) => (at === i ? { ...d, ...change } : d)) })
  return (
    <div className="grid max-w-3xl gap-5">
      <Card title={t('rules.online_title')}>
        <div className="grid gap-4">
          <Toggle
            label={t('rules.online')}
            hint={t('rules.online_hint')}
            checked={rules.online}
            onChange={(online) => set({ online })}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectField
              label={t('rules.confirm_phone')}
              hint={t('rules.confirm_phone_hint')}
              value={rules.confirmPhone}
              onChange={(e) => set({ confirmPhone: e.target.value as BookingRules['confirmPhone'] })}
              options={(['never', 'busy', 'always'] as const).map((v) => ({
                value: v,
                label: t(`rules.confirm_${v}`),
              }))}
            />
            {rules.confirmPhone === 'busy' && (
              <NumberField
                label={t('rules.busy_per_hour')}
                value={rules.busyPerHour}
                onChange={(n) => set({ busyPerHour: n || 1 })}
              />
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <p dir="ltr" className="min-w-0 break-all text-ink-soft" data-testid="booking-url">
              {url}
            </p>
            <Button
              variant="secondary"
              size="sm"
              icon={<Copy className="size-4" aria-hidden />}
              onClick={() => navigator.clipboard?.writeText(url).then(() => toast('done', t('rules.copied')))}
            >
              {t('rules.copy')}
            </Button>
          </div>
          <OccasionRules value={rules.occasionTasks} onChange={(occasionTasks) => set({ occasionTasks })} />
          <Toggle
            label={t('rules.tell_free')}
            hint={t('rules.tell_free_hint')}
            checked={rules.tellWhenFree}
            onChange={(tellWhenFree) => set({ tellWhenFree })}
          />
          <TextField
            label={t('rules.prayer_room')}
            hint={t('rules.prayer_room_hint')}
            value={rules.prayerRoom ?? ''}
            maxLength={200}
            onChange={(e) => set({ prayerRoom: e.target.value || null })}
          />
          <Toggle
            label={t('rules.waitlist')}
            hint={t('rules.waitlist_hint')}
            checked={rules.waitlistOnline}
            onChange={(waitlistOnline) => set({ waitlistOnline })}
          />
          {rules.waitlistOnline && (
            <div className="grid justify-items-start gap-2" data-testid="queue-code">
              <p className="font-medium">{t('rules.waitlist_code')}</p>
              <QrCode value={`${url}/wait`} className="size-56" />
              <p dir="ltr" className="break-all text-sm text-ink-soft">{`${url}/wait`}</p>
              <Link to="/print/queue-code" className="inline-flex min-h-11 items-center underline">
                {t('rules.waitlist_print')}
              </Link>
            </div>
          )}
          <div className="grid gap-2">
            <p className="font-medium">{t('rules.widget')}</p>
            <p className="text-sm text-ink-soft">{t('rules.widget_hint')}</p>
            <code
              dir="ltr"
              className="break-all rounded-control bg-sunken px-3 py-2 text-sm"
              data-testid="widget"
            >
              {widgetOf(url)}
            </code>
            <div>
              <Button
                variant="secondary"
                size="sm"
                icon={<Copy className="size-4" aria-hidden />}
                onClick={() =>
                  navigator.clipboard?.writeText(widgetOf(url)).then(() => toast('done', t('rules.copied')))
                }
              >
                {t('rules.widget_copy')}
              </Button>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <NumberField
              label={t('rules.min_party')}
              value={rules.onlineMinParty}
              onChange={(n) => set({ onlineMinParty: n ?? 0 })}
            />
            <NumberField
              label={t('rules.max_party')}
              value={rules.onlineMaxParty}
              onChange={(n) => set({ onlineMaxParty: n ?? 0 })}
            />
            <NumberField
              label={t('rules.notice')}
              value={rules.noticeMinutes}
              onChange={(n) => set({ noticeMinutes: n ?? 0 })}
            />
            <NumberField
              label={t('rules.days_ahead')}
              value={rules.maxDaysAhead}
              onChange={(n) => set({ maxDaysAhead: n ?? 0 })}
            />
          </div>
        </div>
      </Card>
      <Card title={t('rules.sittings')}>
        <p className="mb-3 text-ink-soft">{t('rules.sittings_hint')}</p>
        <Periods value={rules.periods} onChange={(periods) => set({ periods })} />
      </Card>
      <Card title={t('rules.pace_title')}>
        <div className="grid gap-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectField
              label={t('rules.slot')}
              value={String(rules.slotMinutes)}
              onChange={(e) => set({ slotMinutes: Number(e.target.value) as BookingRules['slotMinutes'] })}
              options={[15, 30, 60].map((n) => ({ value: String(n), label: t('minutes', { count: n }) }))}
            />
            <NumberField
              label={t('rules.pace')}
              hint={t('rules.pace_hint')}
              value={rules.coversPerQuarterHour}
              onChange={(n) => set({ coversPerQuarterHour: n || null })}
            />
            <NumberField
              label={t('rules.grace')}
              value={rules.graceMinutes}
              onChange={(n) => set({ graceMinutes: n ?? 0 })}
            />
            <SelectField
              label={t('rules.cut_off')}
              hint={t('rules.cut_off_hint')}
              value={rules.whenCutOff}
              onChange={(e) => set({ whenCutOff: e.target.value as 'request' | 'confirm' })}
              options={(['request', 'confirm'] as const).map((value) => ({
                value,
                label: t(`rules.cut_off.${value}`),
              }))}
            />
            <NumberField
              label={t('rules.cut_off_after')}
              value={rules.cutOffMinutes}
              onChange={(n) => set({ cutOffMinutes: Math.max(2, n ?? 10) })}
            />
            <NumberField
              label={t('rules.answer_minutes')}
              value={rules.answerMinutes}
              onChange={(n) => set({ answerMinutes: Math.max(5, n ?? 15) })}
            />
          </div>
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-medium">{t('rules.stays')}</legend>
            {rules.stays.map((stay, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: fixed list of sizes
              <div key={i} className="grid grid-cols-2 gap-3">
                <NumberField
                  label={t('rules.up_to')}
                  value={stay.upTo}
                  onChange={(n) =>
                    set({ stays: rules.stays.map((s, at) => (at === i ? { ...s, upTo: n ?? 0 } : s)) })
                  }
                />
                <NumberField
                  label={t('rules.stay_minutes')}
                  value={stay.minutes}
                  onChange={(n) =>
                    set({ stays: rules.stays.map((s, at) => (at === i ? { ...s, minutes: n ?? 0 } : s)) })
                  }
                />
              </div>
            ))}
          </fieldset>
        </div>
      </Card>
      <Card title={t('rules.reminders')}>
        <div className="grid grid-cols-2 gap-3">
          {[0, 1].map((i) => (
            <NumberField
              key={i}
              label={t(i === 0 ? 'rules.reminder_first' : 'rules.reminder_second')}
              value={rules.reminderHours[i] ?? null}
              onChange={(n) => {
                const next = [rules.reminderHours[0], rules.reminderHours[1]]
                next[i] = n || undefined
                set({ reminderHours: next.filter((h): h is number => h !== undefined) })
              }}
            />
          ))}
        </div>
      </Card>
      <Card title={t('rules.closed')}>
        <div className="flex flex-wrap items-end gap-3">
          <TextField
            label={t('rules.closed_date')}
            type="date"
            value={closed}
            onChange={(e) => setClosed(e.target.value)}
          />
          <Button
            variant="secondary"
            disabled={!closed || rules.closedDates.includes(closed)}
            onClick={() => {
              set({ closedDates: [...rules.closedDates, closed].sort() })
              setClosed('')
            }}
          >
            {t('rules.close_day')}
          </Button>
        </div>
        <ul className="mt-3 flex flex-wrap gap-2">
          {rules.closedDates.map((date) => (
            <li key={date}>
              <Button
                variant="secondary"
                size="sm"
                icon={<Trash2 className="size-4" aria-hidden />}
                onClick={() => set({ closedDates: rules.closedDates.filter((d) => d !== date) })}
              >
                <span dir="ltr">{date}</span>
              </Button>
            </li>
          ))}
        </ul>
      </Card>
      <Card title={t('rules.special')}>
        <p className="mb-3 text-ink-soft">{t('rules.special_hint')}</p>
        <div className="grid gap-5">
          {rules.specialDays.map((days, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: entries have no id
            <div key={i} className="grid gap-3 rounded-card border border-line p-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <TextField
                  label={t('rules.special_name')}
                  value={days.name}
                  onChange={(e) => special(i, { name: e.target.value })}
                />
                <TextField
                  label={t('rules.sitting_name_ar')}
                  dir="rtl"
                  lang="ar"
                  value={days.nameAr}
                  onChange={(e) => special(i, { nameAr: e.target.value })}
                />
                <TextField
                  label={t('rules.first_day')}
                  type="date"
                  value={days.from}
                  onChange={(e) => special(i, { from: e.target.value })}
                />
                <TextField
                  label={t('rules.last_day')}
                  type="date"
                  value={days.to}
                  onChange={(e) => special(i, { to: e.target.value })}
                />
              </div>
              <Periods value={days.periods} onChange={(periods) => special(i, { periods })} />
              <div>
                <Button
                  variant="quiet"
                  size="sm"
                  onClick={() => set({ specialDays: rules.specialDays.filter((_, at) => at !== i) })}
                >
                  {t('rules.remove_special')}
                </Button>
              </div>
            </div>
          ))}
          <div>
            <Button
              variant="secondary"
              icon={<Plus className="size-4" aria-hidden />}
              onClick={() =>
                set({
                  specialDays: [
                    ...rules.specialDays,
                    {
                      name: '',
                      nameAr: '',
                      from: '',
                      to: '',
                      periods: [
                        {
                          name: t('rules.iftar'),
                          nameAr: 'الإفطار',
                          days: [],
                          from: '18:30',
                          to: '18:30',
                          stayMinutes: 120,
                        },
                      ],
                    },
                  ],
                })
              }
            >
              {t('rules.add_special')}
            </Button>
          </div>
        </div>
      </Card>
      <SpendRules rules={rules} onChange={set} />
      <Card title={t('rules.deposits')}>
        <p className="mb-3 text-ink-soft">{t('rules.deposits_hint')}</p>
        <div className="grid gap-4">
          {rules.deposits.map((d, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: entries have no id
            <div key={i} className="grid gap-3 rounded-card border border-line p-4 sm:grid-cols-2">
              <NumberField
                label={t('rules.from_party')}
                value={d.minParty}
                onChange={(n) => deposit(i, { minParty: n ?? 0 })}
              />
              <NumberField
                label={t('rules.late_cancel')}
                value={d.lateCancelHours}
                onChange={(n) => deposit(i, { lateCancelHours: n ?? 0 })}
              />
              <MoneyField
                label={t('rules.deposit_each')}
                value={d.depositPerGuestFils as Fils}
                onChange={(v) => deposit(i, { depositPerGuestFils: v ?? 0 })}
              />
              <MoneyField
                label={t('rules.fee_each')}
                value={d.noShowFeePerGuestFils as Fils}
                onChange={(v) => deposit(i, { noShowFeePerGuestFils: v ?? 0 })}
              />
              <div>
                <Button
                  variant="quiet"
                  size="sm"
                  onClick={() => set({ deposits: rules.deposits.filter((_, at) => at !== i) })}
                >
                  {t('rules.remove_deposit')}
                </Button>
              </div>
            </div>
          ))}
          {(rules.deposits.length > 0 || rules.spend.length > 0) && (
            <CheckboxField
              label={t('rules.fee_vat')}
              checked={rules.feeVat}
              onChange={(feeVat) => set({ feeVat })}
            />
          )}
          <div>
            <Button
              variant="secondary"
              icon={<Plus className="size-4" aria-hidden />}
              onClick={() =>
                set({
                  deposits: [
                    ...rules.deposits,
                    { minParty: 6, depositPerGuestFils: 0, noShowFeePerGuestFils: 0, lateCancelHours: 24 },
                  ],
                })
              }
            >
              {t('rules.add_deposit')}
            </Button>
          </div>
        </div>
      </Card>
      {(problem || save.error) && (
        <p role="alert" className="text-danger">
          {problem ?? errorText(save.error)}
        </p>
      )}
      <div className="sticky bottom-0 z-10 border-t border-line bg-canvas py-3">
        <Button size="lg" busy={save.isPending} onClick={submit}>
          {t('rules.save')}
        </Button>
      </div>
    </div>
  )
}
