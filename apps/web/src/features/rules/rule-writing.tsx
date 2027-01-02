import { customersApi, EMIRATES, RULE_AREAS, type RuleChange, VENUE_TYPES } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { Plus } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { useOperator } from '@/entities/operator'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Card,
  CheckboxField,
  Dialog,
  QueryView,
  TextArea,
  TextField,
  useErrorText,
} from '@/shared/ui'

/** The seller's notes on rules of the law that changed. */
export function RuleWriting() {
  const t = useT('operator')
  const { lang } = useI18n()
  const format = useFormat()
  const { can, isSeller } = useOperator()
  const [editing, setEditing] = useState<RuleChange | 'new' | null>(null)
  const query = useApi(customersApi.rules)
  const withdraw = useAction(customersApi.withdrawRule, { refreshes: [customersApi.rules] })
  const writes = isSeller && can('messages')
  return (
    <section className="mt-8 grid gap-3" aria-labelledby="rule-notes">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="rule-notes" className="text-lg font-semibold">
          {t('rules.write_title')}
        </h2>
        {writes && (
          <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setEditing('new')}>
            {t('rules.write')}
          </Button>
        )}
      </div>
      <QueryView query={query}>
        {(rules) => (
          <div className="grid gap-3">
            {rules.map((rule) => (
              <Card key={rule.id}>
                <div className="grid gap-2">
                  <p className="flex flex-wrap items-center gap-2 font-medium">
                    {lang === 'ar' ? rule.titleAr : rule.titleEn}
                    {rule.withdrawnAt && <Badge>{t('rules.withdrawn')}</Badge>}
                  </p>
                  <p className="text-sm text-ink-soft">
                    {t('rules.from', { date: format.date(rule.startsOn) })} ·{' '}
                    {t('rules.read_count', { count: rule.readBy })}
                  </p>
                  {writes && !rule.withdrawnAt && (
                    <div className="flex gap-2">
                      <Button size="sm" variant="secondary" onClick={() => setEditing(rule)}>
                        {t('notice.change')}
                      </Button>
                      <Button
                        size="sm"
                        variant="quiet"
                        onClick={() => withdraw.mutate({ params: { id: rule.id } })}
                      >
                        {t('rules.withdraw')}
                      </Button>
                    </div>
                  )}
                </div>
              </Card>
            ))}
          </div>
        )}
      </QueryView>
      {editing && <Edit rule={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </section>
  )
}

const toggled = <T,>(list: readonly T[], value: T, on: boolean) =>
  on ? [...list, value] : list.filter((x) => x !== value)

function Edit({ rule, onClose }: { rule: RuleChange | null; onClose: () => void }) {
  const t = useT('operator')
  const errorText = useErrorText('operator')
  const [id] = useState(() => rule?.id ?? newId())
  const [form, setForm] = useState({
    titleEn: rule?.titleEn ?? '',
    titleAr: rule?.titleAr ?? '',
    bodyEn: rule?.bodyEn ?? '',
    bodyAr: rule?.bodyAr ?? '',
    sourceUrl: rule?.sourceUrl ?? 'https://',
    sourceDate: rule?.sourceDate ?? '',
    startsOn: rule?.startsOn ?? '',
    emirates: rule?.emirates ?? [],
    venueTypes: rule?.venueTypes ?? [],
    areas: rule?.areas ?? [],
  })
  const set = (change: Partial<typeof form>) => setForm((f) => ({ ...f, ...change }))
  const save = useAction(customersApi.saveRule, { refreshes: [customersApi.rules], onDone: onClose })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    save.mutate({ params: { id }, body: form })
  }
  const text = (key: 'titleEn' | 'titleAr' | 'sourceUrl' | 'sourceDate' | 'startsOn', type = 'text') => (
    <TextField
      label={t(`rules.field.${key}`)}
      type={type}
      dir={key === 'titleAr' ? 'rtl' : 'ltr'}
      required
      value={form[key]}
      onChange={(e) => set({ [key]: e.target.value })}
    />
  )
  return (
    <Dialog
      open
      size="lg"
      onClose={onClose}
      title={t('rules.write')}
      footer={
        <Button type="submit" form="rule" busy={save.isPending}>
          {t('notice.publish')}
        </Button>
      }
    >
      <form id="rule" onSubmit={submit} className="grid gap-3">
        {text('titleEn')}
        <TextArea
          label={t('rules.field.bodyEn')}
          dir="ltr"
          required
          value={form.bodyEn}
          onChange={(e) => set({ bodyEn: e.target.value })}
        />
        {text('titleAr')}
        <TextArea
          label={t('rules.field.bodyAr')}
          dir="rtl"
          required
          value={form.bodyAr}
          onChange={(e) => set({ bodyAr: e.target.value })}
        />
        {text('sourceUrl')}
        {text('sourceDate', 'date')}
        {text('startsOn', 'date')}
        <fieldset className="grid gap-1 sm:grid-cols-2">
          <legend className="font-medium">{t('rules.emirates')}</legend>
          {EMIRATES.map((e) => (
            <CheckboxField
              key={e}
              label={t(`common:emirate.${e}`)}
              checked={form.emirates.includes(e)}
              onChange={(on) => set({ emirates: toggled(form.emirates, e, on) })}
            />
          ))}
        </fieldset>
        <fieldset className="grid max-h-48 gap-1 overflow-y-auto sm:grid-cols-2">
          <legend className="font-medium">{t('rules.venue_types')}</legend>
          {VENUE_TYPES.map((v) => (
            <CheckboxField
              key={v}
              label={t(`common:venue.${v}`)}
              checked={form.venueTypes.includes(v)}
              onChange={(on) => set({ venueTypes: toggled(form.venueTypes, v, on) })}
            />
          ))}
        </fieldset>
        <fieldset className="grid gap-1 sm:grid-cols-2">
          <legend className="font-medium">{t('rules.areas')}</legend>
          {RULE_AREAS.map((a) => (
            <CheckboxField
              key={a}
              label={t(`rules.area.${a}`)}
              checked={form.areas.includes(a)}
              onChange={(on) => set({ areas: toggled(form.areas, a, on) })}
            />
          ))}
        </fieldset>
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
      </form>
    </Dialog>
  )
}
