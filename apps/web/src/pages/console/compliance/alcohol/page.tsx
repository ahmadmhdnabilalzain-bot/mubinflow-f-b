import { complianceApi, type MayServe, type ServingSettings } from '@mubinflow/contracts'
import { CircleCheck, CircleSlash, Plus } from 'lucide-react'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { dubaiToday } from '@/features/compliance/common'
import { IdCheckDialog } from '@/features/compliance/id-check-dialog'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Button,
  Card,
  EmptyState,
  ExportButton,
  IconButton,
  PageHeader,
  PrintButton,
  QueryView,
  SelectField,
  Table,
  TextArea,
  TextField,
  Toggle,
  useErrorText,
  useToast,
} from '@/shared/ui'

export default function ServingPage() {
  const t = useT('compliance')
  const format = useFormat()
  const { branch, can } = useSession()
  const [checking, setChecking] = useState(false)
  const serving = useApi(complianceApi.serving, { live: ['compliance'], enabled: can('compliance.record') })
  const licensed = branch.alcoholLicensed || branch.shishaLicensed
  return (
    <>
      <PageHeader
        title={t('serving.title')}
        intro={t('serving.intro')}
        actions={
          <>
            {licensed && can('compliance.record') && (
              <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setChecking(true)}>
                {t('id.title')}
              </Button>
            )}
            <ExportButton
              fileName={t('serving.log')}
              rows={serving.data?.checks ?? []}
              columns={[
                { header: t('records.when'), kind: 'datetime', value: (c) => c.at },
                { header: t('id.for'), value: (c) => t(`serve.${c.kind}`) },
                { header: t('records.result'), value: (c) => t(`id.outcome.${c.outcome}`) },
                { header: t('id.document'), value: (c) => t(`id.doc.${c.document}`) },
                { header: t('id.reason'), value: (c) => (c.reason ? t(`id.refusal.${c.reason}`) : '') },
                { header: t('records.person'), value: (c) => c.userName },
              ]}
            />
            <PrintButton />
          </>
        }
      />
      {!can('compliance.record') ? (
        <EmptyState title={t('common:errors.forbidden')} />
      ) : (
        <QueryView query={serving}>
          {(data) => (
            <div className="grid gap-5">
              <div className="grid gap-4 sm:grid-cols-2">
                <Verdict name={t('serve.alcohol')} verdict={data.alcohol} />
                <Verdict name={t('serve.shisha')} verdict={data.shisha} />
              </div>
              {licensed && can('compliance.manage') && <Settings settings={data.settings} />}
              {(branch.emirate === 'DXB' || branch.emirate === 'SHJ') && can('compliance.manage') && (
                <Ramadan
                  settings={data.settings}
                  display={{ from: data.displayFrom, caseCm: data.displayCaseCm }}
                />
              )}
              {can('compliance.alcohol_report') && branch.alcoholLicensed && <AlcoholSales />}
              <h2 className="font-semibold">{t('serving.log')}</h2>
              {data.checks.length === 0 ? (
                <EmptyState title={t('serving.log_empty')} body={t('serving.log_empty_body')} />
              ) : (
                <Table
                  caption={t('serving.log')}
                  rows={data.checks}
                  rowKey={(c) => c.id}
                  columns={[
                    { key: 'when', header: t('records.when'), cell: (c) => format.dateTime(c.at) },
                    {
                      key: 'result',
                      header: t('records.result'),
                      cell: (c) =>
                        [
                          t(`serve.${c.kind}`),
                          t(`id.outcome.${c.outcome}`),
                          c.reason && t(`id.refusal.${c.reason}`),
                        ]
                          .filter(Boolean)
                          .join(' · '),
                    },
                    {
                      key: 'doc',
                      header: t('id.document'),
                      optional: true,
                      cell: (c) => t(`id.doc.${c.document}`),
                    },
                    { key: 'who', header: t('records.person'), cell: (c) => c.userName },
                  ]}
                />
              )}
            </div>
          )}
        </QueryView>
      )}
      {checking && <IdCheckDialog onClose={() => setChecking(false)} />}
    </>
  )
}

function Verdict({ name, verdict }: { name: string; verdict: MayServe }) {
  const t = useT('compliance')
  const Icon = verdict.allowed ? CircleCheck : CircleSlash
  return (
    <div className="flex items-start gap-3 rounded-card border border-line bg-surface p-5">
      <Icon className={verdict.allowed ? 'size-7 text-brand' : 'size-7 text-ink-soft'} aria-hidden />
      <div>
        <p className="font-semibold">{name}</p>
        <p>
          {verdict.allowed
            ? t('serving.allowed', { age: verdict.minAge })
            : t(`serving.reason.${verdict.reason}`)}
        </p>
      </div>
    </div>
  )
}

function Settings({ settings }: { settings: ServingSettings }) {
  const t = useT('compliance')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('compliance')
  const { branch } = useSession()
  const [values, setValues] = useState(settings)
  const [dryDay, setDryDay] = useState('')
  const save = useAction(complianceApi.saveServing, {
    refreshes: [complianceApi.serving],
    onDone: () => toast('done', t('saved')),
  })
  const time = (
    key: 'alcoholFrom' | 'alcoholTo' | 'foodFrom' | 'foodTo' | 'shishaFrom' | 'shishaTo',
    label: string,
  ) => (
    <TextField
      type="time"
      label={label}
      value={values[key] ?? ''}
      onChange={(e) => setValues({ ...values, [key]: e.target.value || null })}
    />
  )
  return (
    <Card title={t('serving.licence')}>
      <form
        className="grid gap-4 print:hidden"
        onSubmit={(e) => {
          e.preventDefault()
          save.mutate({ body: values })
        }}
      >
        {branch.alcoholLicensed && (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              {time('alcoholFrom', t('serving.alcohol_from'))}
              {time('alcoholTo', t('serving.alcohol_to'))}
            </div>
            <Week values={values} onChange={setValues} />
            <Extensions values={values} onChange={setValues} />
            {branch.emirate === 'AUH' && (
              <div className="grid gap-1">
                <div className="grid gap-3 sm:grid-cols-2">
                  {time('foodFrom', t('serving.food_from'))}
                  {time('foodTo', t('serving.food_to'))}
                </div>
                <p className="text-sm text-ink-soft">{t('serving.food_hint')}</p>
              </div>
            )}
            <TextArea
              label={t('serving.alcohol_areas')}
              value={values.alcoholAreas}
              onChange={(e) => setValues({ ...values, alcoholAreas: e.target.value })}
            />
            <Toggle
              label={t('serving.licensed_only')}
              hint={t('serving.licensed_only_hint')}
              checked={values.alcoholLicensedAreasOnly}
              onChange={(on) => setValues({ ...values, alcoholLicensedAreasOnly: on })}
            />
            <SelectField
              label={t('serving.pickup')}
              hint={t('serving.pickup_hint')}
              value={values.alcoholPickup}
              onChange={(e) =>
                setValues({ ...values, alcoholPickup: e.target.value as ServingSettings['alcoholPickup'] })
              }
              options={(['unasked', 'allow', 'block'] as const).map((v) => ({
                value: v,
                label: t(`serving.pickup_${v}`),
              }))}
            />
            <SelectField
              label={t('serving.self_order')}
              hint={t('serving.self_order_hint')}
              value={values.alcoholSelfOrder}
              onChange={(e) =>
                setValues({
                  ...values,
                  alcoholSelfOrder: e.target.value as ServingSettings['alcoholSelfOrder'],
                })
              }
              options={(['unasked', 'allow', 'block'] as const).map((v) => ({
                value: v,
                label: t(`serving.pickup_${v}`),
              }))}
            />
            <fieldset className="grid gap-2">
              <legend className="mb-1 text-sm font-medium">{t('serving.dry_days')}</legend>
              <ul className="flex flex-wrap gap-2">
                {values.dryDays.map((d) => (
                  <li key={d} className="flex items-center rounded-control border border-line ps-3">
                    {format.date(d)}
                    <IconButton
                      size="sm"
                      label={t('serving.remove_day', { date: format.date(d) })}
                      onClick={() => setValues({ ...values, dryDays: values.dryDays.filter((x) => x !== d) })}
                    >
                      ×
                    </IconButton>
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap items-end gap-2">
                <TextField
                  type="date"
                  label={t('serving.add_day')}
                  min={dubaiToday()}
                  value={dryDay}
                  onChange={(e) => setDryDay(e.target.value)}
                />
                <Button
                  variant="secondary"
                  disabled={!dryDay || values.dryDays.includes(dryDay)}
                  onClick={() => {
                    setValues({ ...values, dryDays: [...values.dryDays, dryDay].sort() })
                    setDryDay('')
                  }}
                >
                  {t('serving.add_day_button')}
                </Button>
              </div>
            </fieldset>
          </>
        )}
        {branch.shishaLicensed && (
          <>
            <Toggle
              label={t('serving.shisha_special')}
              hint={t('serving.shisha_special_hint')}
              checked={values.shishaSpecialHours}
              onChange={(on) => setValues({ ...values, shishaSpecialHours: on })}
            />
            <div className="grid gap-3 sm:grid-cols-2">
              {time('shishaFrom', t('serving.shisha_from'))}
              {time('shishaTo', t('serving.shisha_to'))}
            </div>
            <TextArea
              label={t('serving.shisha_areas')}
              value={values.shishaAreas}
              onChange={(e) => setValues({ ...values, shishaAreas: e.target.value })}
            />
          </>
        )}
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
        <div>
          <Button type="submit" busy={save.isPending}>
            {t('serving.save')}
          </Button>
        </div>
      </form>
      <dl className="hidden gap-1 print:grid">
        <dd>{[values.alcoholFrom, values.alcoholTo].filter(Boolean).join(' – ')}</dd>
        <dd>{values.alcoholAreas}</dd>
        <dd>{values.shishaAreas}</dd>
      </dl>
    </Card>
  )
}

const WEEK = [1, 2, 3, 4, 5, 6, 0]

/** Hours that differ by day of the week. A day left empty keeps the usual hours. */
function Week({ values, onChange }: { values: ServingSettings; onChange: (v: ServingSettings) => void }) {
  const t = useT('compliance')
  const people = useT('people')
  const set = (day: number, key: 'from' | 'to', value: string) => {
    const old = values.alcoholWeek.find((w) => w.day === day) ?? { day, from: '', to: '' }
    const next = { ...old, [key]: value }
    const others = values.alcoholWeek.filter((w) => w.day !== day)
    onChange({ ...values, alcoholWeek: next.from || next.to ? [...others, next] : others })
  }
  return (
    <details>
      <summary className="cursor-pointer text-sm font-medium">{t('serving.week')}</summary>
      <p className="text-sm text-ink-soft">{t('serving.week_hint')}</p>
      {WEEK.map((day) => (
        <div key={day} className="grid gap-3 sm:grid-cols-2">
          {(['from', 'to'] as const).map((key) => (
            <TextField
              key={key}
              type="time"
              label={t(`serving.day_${key}`, { day: people(`weekday.${day}`) })}
              value={values.alcoholWeek.find((w) => w.day === day)?.[key] ?? ''}
              onChange={(e) => set(day, key, e.target.value)}
            />
          ))}
        </div>
      ))}
    </details>
  )
}

/** A later end the authority granted for a date. */
function Extensions({
  values,
  onChange,
}: {
  values: ServingSettings
  onChange: (v: ServingSettings) => void
}) {
  const t = useT('compliance')
  const format = useFormat()
  const [date, setDate] = useState('')
  const [until, setUntil] = useState('')
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-1 text-sm font-medium">{t('serving.extensions')}</legend>
      <ul className="flex flex-wrap gap-2">
        {values.alcoholExtensions.map((x) => (
          <li key={x.date} className="flex items-center rounded-control border border-line ps-3">
            {t('serving.extension', { date: format.date(x.date), until: x.until })}
            <IconButton
              size="sm"
              label={t('serving.remove_day', { date: format.date(x.date) })}
              onClick={() =>
                onChange({
                  ...values,
                  alcoholExtensions: values.alcoholExtensions.filter((e) => e.date !== x.date),
                })
              }
            >
              ×
            </IconButton>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-end gap-2">
        <TextField
          type="date"
          label={t('serving.extension_date')}
          min={dubaiToday()}
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
        <TextField
          type="time"
          label={t('serving.extension_until')}
          value={until}
          onChange={(e) => setUntil(e.target.value)}
        />
        <Button
          variant="secondary"
          disabled={!date || !until}
          onClick={() => {
            const others = values.alcoholExtensions.filter((e) => e.date !== date)
            onChange({ ...values, alcoholExtensions: [...others, { date, until }] })
            setDate('')
            setUntil('')
          }}
        >
          {t('serving.extension_add')}
        </Button>
      </div>
    </fieldset>
  )
}

/** Only in Dubai and Sharjah: what this year's circular says about Ramadan. */
function Ramadan({
  settings,
  display,
}: {
  settings: ServingSettings
  /** As saved: from when food may be shown, and in what. */
  display: { from: string | null; caseCm: number }
}) {
  const t = useT('compliance')
  const toast = useToast()
  const errorText = useErrorText('compliance')
  const { branch } = useSession()
  const [values, setValues] = useState(
    settings.ramadan ?? {
      from: '',
      to: '',
      noLiveMusic: false,
      dineInClosedFrom: null as string | null,
      dineInClosedTo: null as string | null,
      nightclubsClosed: false,
      iftarAt: null as string | null,
    },
  )
  const save = useAction(complianceApi.saveServing, {
    refreshes: [complianceApi.serving],
    onDone: () => toast('done', t('saved')),
  })
  return (
    <Card title={t('ramadan.title')}>
      <form
        className="grid gap-4 print:hidden"
        onSubmit={(e) => {
          e.preventDefault()
          save.mutate({ body: { ...settings, ramadan: values.from && values.to ? values : null } })
        }}
      >
        <p className="text-ink-soft">{t('ramadan.hint')}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField
            type="date"
            label={t('ramadan.from')}
            value={values.from}
            onChange={(e) => setValues({ ...values, from: e.target.value })}
          />
          <TextField
            type="date"
            label={t('ramadan.to')}
            value={values.to}
            onChange={(e) => setValues({ ...values, to: e.target.value })}
          />
        </div>
        {branch.emirate === 'DXB' ? (
          <>
            <Toggle
              label={t('ramadan.no_music')}
              checked={values.noLiveMusic}
              onChange={(noLiveMusic) => setValues({ ...values, noLiveMusic })}
            />
            {branch.venueTypes.includes('nightclub') && (
              <Toggle
                label={t('ramadan.nightclubs_closed')}
                checked={values.nightclubsClosed}
                onChange={(nightclubsClosed) => setValues({ ...values, nightclubsClosed })}
              />
            )}
          </>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {(['dineInClosedFrom', 'dineInClosedTo'] as const).map((key) => (
              <TextField
                key={key}
                type="time"
                label={t(key === 'dineInClosedFrom' ? 'ramadan.closed_from' : 'ramadan.closed_to')}
                hint={t('ramadan.closed_hint')}
                value={values[key] ?? ''}
                onChange={(e) => setValues({ ...values, [key]: e.target.value || null })}
              />
            ))}
          </div>
        )}
        {branch.emirate === 'SHJ' && (
          <>
            <TextField
              type="time"
              label={t('ramadan.iftar')}
              value={values.iftarAt ?? ''}
              onChange={(e) => setValues({ ...values, iftarAt: e.target.value || null })}
            />
            {display.from && (
              <p className="font-medium">
                {t('ramadan.display', { time: display.from, height: display.caseCm })}
              </p>
            )}
          </>
        )}
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
        <div>
          <Button type="submit" busy={save.isPending}>
            {t('ramadan.save')}
          </Button>
        </div>
      </form>
    </Card>
  )
}

/** The records of alcohol sold, received and held that the licence holder may be asked for. */
function AlcoholSales() {
  const t = useT('compliance')
  const format = useFormat()
  const name = useLocalName()
  const [from, setFrom] = useState(() => dubaiToday(-29))
  const [to, setTo] = useState(() => dubaiToday())
  const report = useApi(complianceApi.alcoholReport, { query: { from, to }, keepPrevious: true })
  const amount = (qty: number, unit?: string | null) =>
    [format.number(qty / 1000), unit ? t(`alcohol.unit.${unit}`) : ''].filter(Boolean).join(' ')
  const sales = report.data?.sales ?? []
  return (
    <Card title={t('alcohol.title')}>
      <div className="grid gap-4">
        <p className="text-ink-soft">{t('alcohol.intro')}</p>
        <div className="flex flex-wrap items-end gap-3 print:hidden">
          <TextField
            type="date"
            label={t('period.from')}
            value={from}
            max={to}
            onChange={(e) => setFrom(e.target.value)}
          />
          <TextField
            type="date"
            label={t('period.to')}
            value={to}
            min={from}
            onChange={(e) => setTo(e.target.value)}
          />
          <ExportButton
            fileName={t('alcohol.title')}
            rows={sales}
            columns={[
              { header: t('records.when'), value: (s) => format.dateTime(s.soldAt) },
              { header: t('alcohol.document'), value: (s) => s.documentNumber },
              { header: t('alcohol.item'), value: (s) => name(s) },
              { header: t('alcohol.quantity'), value: (s) => s.qty / 1000 },
              { header: t('alcohol.net'), value: (s) => s.netFils / 100 },
              { header: t('alcohol.vat'), value: (s) => s.vatFils / 100 },
            ]}
          />
          <PrintButton />
        </div>
        <QueryView query={report}>
          {(data) => (
            <div className="grid gap-4">
              <p className="font-semibold">
                {t('alcohol.total', {
                  value: format.money(data.sales.reduce((sum, s) => sum + s.netFils, 0)),
                })}
              </p>
              {data.sales.length === 0 ? (
                <EmptyState title={t('alcohol.none')} body={t('alcohol.none_body')} />
              ) : (
                <Table
                  caption={t('alcohol.title')}
                  rows={data.sales}
                  rowKey={(s) => s.id}
                  columns={[
                    { key: 'when', header: t('records.when'), cell: (s) => format.dateTime(s.soldAt) },
                    { key: 'item', header: t('alcohol.item'), cell: (s) => name(s) },
                    { key: 'qty', header: t('alcohol.quantity'), cell: (s) => amount(s.qty) },
                    { key: 'net', header: t('alcohol.net'), cell: (s) => format.money(s.netFils) },
                    {
                      key: 'doc',
                      header: t('alcohol.document'),
                      optional: true,
                      cell: (s) => s.documentNumber,
                    },
                  ]}
                />
              )}
              {data.received.length > 0 && (
                <Table
                  caption={t('alcohol.received')}
                  rows={data.received}
                  rowKey={(r) => r.id}
                  columns={[
                    { key: 'when', header: t('records.when'), cell: (r) => format.date(r.receivedOn) },
                    { key: 'item', header: t('alcohol.item'), cell: (r) => name(r) },
                    { key: 'qty', header: t('alcohol.quantity'), cell: (r) => amount(r.qty, r.baseUnit) },
                    { key: 'from', header: t('alcohol.supplier'), cell: (r) => r.supplierName ?? '' },
                  ]}
                />
              )}
              {data.stock.length > 0 && (
                <Table
                  caption={t('alcohol.in_stock')}
                  rows={data.stock}
                  rowKey={(s) => s.ingredientId}
                  columns={[
                    { key: 'item', header: t('alcohol.item'), cell: (s) => name(s) },
                    { key: 'qty', header: t('alcohol.in_stock'), cell: (s) => amount(s.qty, s.baseUnit) },
                  ]}
                />
              )}
            </div>
          )}
        </QueryView>
      </div>
    </Card>
  )
}
