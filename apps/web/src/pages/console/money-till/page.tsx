import { Currency, type GatewaySettings, paymentsApi, type TillSettings } from '@mubinflow/contracts'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { CardWarning } from '@/features/ordering/card-warning.tsx'
import { DecimalField } from '@/features/payments/foreign.tsx'
import { KeyCheck, useKeyError } from '@/features/payments/key-check.tsx'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import {
  Button,
  Card,
  CheckboxField,
  MoneyField,
  PageHeader,
  QueryView,
  SelectField,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'
import { GiftPageCard } from './gift-page.tsx'
import { TreatsCard } from './treats.tsx'

export default function TillSettingsPage() {
  const t = useT('payments')
  const { can } = useSession()
  const till = useApi(paymentsApi.till, { enabled: can('payments.take') })
  const gateway = useApi(paymentsApi.gateway, { enabled: can('payments.manage') })
  return (
    <>
      <PageHeader title={t('nav.settings')} />
      <CardWarning />
      <div className="grid max-w-2xl gap-5">
        <QueryView query={till}>{(data) => <Till settings={data.settings} />}</QueryView>
        {can('payments.manage') && (
          <QueryView query={gateway}>
            {(data) => (
              <>
                <Online settings={data} />
                <Beside settings={data} />
              </>
            )}
          </QueryView>
        )}
        {can('payments.manage') && <GiftPageCard />}
        {can('payments.manage') && <TreatsCard />}
      </div>
    </>
  )
}

function Till({ settings }: { settings: TillSettings }) {
  const t = useT('payments')
  const toast = useToast()
  const errorText = useErrorText('payments')
  const [form, setForm] = useState(settings)
  const save = useAction(paymentsApi.saveTillSettings, {
    refreshes: [paymentsApi.till],
    onDone: () => toast('done', t('settings.saved')),
  })
  return (
    <Card title={t('settings.till')}>
      <form
        className="grid gap-3"
        onSubmit={(event) => {
          event.preventDefault()
          save.mutate({ body: form }, { onError: (e) => toast('error', errorText(e)) })
        }}
      >
        <SelectField
          label={t('settings.coin')}
          hint={t('settings.coin_hint')}
          value={String(form.coinFils)}
          onChange={(e) => setForm({ ...form, coinFils: Number(e.target.value) })}
          options={[
            { value: '25', label: t('settings.coin_25') },
            { value: '50', label: t('settings.coin_50') },
            { value: '100', label: t('settings.coin_100') },
            { value: '1', label: t('settings.coin_1') },
          ]}
        />
        <MoneyField
          label={t('settings.explain_above')}
          value={form.explainAboveFils}
          onChange={(value) => setForm({ ...form, explainAboveFils: value ?? 0 })}
        />
        <MoneyField
          label={t('settings.refund_limit')}
          hint={t('settings.limit_hint')}
          value={form.refundLimitFils}
          onChange={(value) => setForm({ ...form, refundLimitFils: value ?? 0 })}
        />
        <MoneyField
          label={t('settings.payout_limit')}
          hint={t('settings.limit_hint')}
          value={form.payOutLimitFils}
          onChange={(value) => setForm({ ...form, payOutLimitFils: value ?? 0 })}
        />
        <MoneyField
          label={t('till_settings.offline_card')}
          hint={t('till_settings.offline_card_hint')}
          value={form.offlineCardFils}
          onChange={(value) => setForm({ ...form, offlineCardFils: value ?? 0 })}
        />
        <TextField
          label={t('till_settings.card_months')}
          hint={t('till_settings.card_months_hint')}
          inputMode="numeric"
          dir="ltr"
          value={String(form.refundedCardMonths)}
          onChange={(e) =>
            setForm({ ...form, refundedCardMonths: Number(e.target.value.replace(/\D/g, '')) })
          }
        />
        <SelectField
          label={t('settings.terminal')}
          value={form.terminal}
          onChange={(e) => setForm({ ...form, terminal: e.target.value as TillSettings['terminal'] })}
          options={[
            { value: 'manual', label: t('settings.terminal_manual') },
            { value: 'connected', label: t('settings.terminal_connected') },
          ]}
        />
        <Currencies list={form.currencies} onChange={(currencies) => setForm({ ...form, currencies })} />
        <Button type="submit" className="justify-self-start" busy={save.isPending}>
          {t('common:save')}
        </Button>
      </form>
    </Card>
  )
}

/** Notes of other currencies the till takes, each at the rate the owner sets. */
function Currencies({
  list,
  onChange,
}: {
  list: TillSettings['currencies']
  onChange: (list: TillSettings['currencies']) => void
}) {
  const t = useT('payments')
  const unused = Currency.options.filter((code) => !list.some((c) => c.code === code))
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-1 text-sm font-medium">{t('settings.currencies')}</legend>
      <p className="text-sm text-ink-soft">{t('settings.currencies_hint')}</p>
      {list.map((entry) => (
        <div key={entry.code} className="flex flex-wrap items-end gap-2">
          <DecimalField
            label={t('settings.rate', { currency: t(`currency.${entry.code}`) })}
            places={6}
            value={entry.rateMicros || null}
            onChange={(rate) =>
              onChange(list.map((c) => (c.code === entry.code ? { ...c, rateMicros: rate ?? 0 } : c)))
            }
          />
          <Button
            variant="quiet"
            aria-label={t('settings.currency_remove', { currency: t(`currency.${entry.code}`) })}
            onClick={() => onChange(list.filter((c) => c.code !== entry.code))}
          >
            {t('settings.remove')}
          </Button>
        </div>
      ))}
      {unused.length > 0 && (
        <SelectField
          label={t('settings.currency_add')}
          value=""
          placeholder={t('settings.currency_choose')}
          onChange={(e) =>
            e.target.value && onChange([...list, { code: Currency.parse(e.target.value), rateMicros: 0 }])
          }
          options={unused.map((code) => ({ value: code, label: t(`currency.${code}`) }))}
        />
      )}
    </fieldset>
  )
}

function Online({ settings }: { settings: GatewaySettings }) {
  const t = useT('payments')
  const toast = useToast()
  const errorText = useErrorText('payments')
  const { lang } = useI18n()
  const words = (text: { en: string; ar: string }) => text[lang]
  const [provider, setProvider] = useState(settings.provider ?? '')
  const [testMode, setTestMode] = useState(settings.testMode)
  const [typed, setTyped] = useState<Record<string, string>>({})
  const company = settings.companies.find((entry) => entry.id === provider)
  // What is stored belongs to the company that is on, not to one just picked from the list.
  const current = provider === settings.provider
  const shownValue = (key: string) => typed[key] ?? (current ? (settings.values[key] ?? '') : '')
  const check = useAction(paymentsApi.checkGateway)
  const keyError = useKeyError(company)
  const save = useAction(paymentsApi.saveGateway, {
    refreshes: [paymentsApi.gateway, paymentsApi.till],
    onDone: (saved) => {
      setTyped({})
      toast('done', t('settings.saved'))
      // The company is asked at once whether it takes the keys.
      if (saved.provider && saved.missing.every((key) => key === 'webhookSecret')) check.mutate({ body: {} })
    },
  })
  return (
    <Card title={t('settings.online')}>
      <form
        aria-label={t('settings.online')}
        className="grid gap-3"
        onSubmit={(event) => {
          event.preventDefault()
          check.reset()
          const fields = Object.fromEntries(
            (company?.fields ?? []).map((field) => [
              field.key,
              field.secret ? (typed[field.key] ?? '') : shownValue(field.key),
            ]),
          )
          save.mutate(
            { body: { provider: provider || null, testMode, fields } },
            { onError: (e) => toast('error', keyError(e)) },
          )
        }}
      >
        <p className="text-ink-soft">{t('settings.online_intro')}</p>
        <SelectField
          label={t('settings.provider')}
          value={provider}
          onChange={(e) => {
            setProvider(e.target.value)
            setTyped({})
            check.reset()
          }}
          placeholder={t('settings.off')}
          options={settings.companies
            .filter((entry) => entry.kind === 'card')
            .map((entry) => ({ value: entry.id, label: words(entry.name) }))}
        />
        {company && !company.confirmed && (
          <p className="rounded-control bg-warn-soft p-2 text-warn">{t('settings.not_tried')}</p>
        )}
        {company?.fields.map((field) => {
          const stored = current && settings.saved.includes(field.key)
          const hint = [
            field.hint && words(field.hint),
            stored &&
              (settings.keyHint && field.need === 'pay'
                ? t('settings.saved_key', { hint: settings.keyHint })
                : t('settings.secret_saved')),
          ]
            .filter(Boolean)
            .join(' · ')
          const label = words(field.label)
          const change = (value: string) => setTyped({ ...typed, [field.key]: value })
          return field.options ? (
            <SelectField
              key={`${company.id}.${field.key}`}
              label={label}
              hint={hint || undefined}
              value={shownValue(field.key)}
              onChange={(e) => change(e.target.value)}
              placeholder={t('settings.currency_choose')}
              options={field.options.map((option) => ({ value: option.value, label: words(option.label) }))}
            />
          ) : (
            <TextField
              key={`${company.id}.${field.key}`}
              label={label}
              hint={hint || undefined}
              type={field.secret ? 'password' : 'text'}
              dir="ltr"
              autoComplete="off"
              value={shownValue(field.key)}
              onChange={(e) => change(e.target.value)}
            />
          )
        })}
        {company && company.fields.length > 0 && (
          <CheckboxField label={t('settings.test_mode')} checked={testMode} onChange={setTestMode} />
        )}
        {current && settings.webhookUrl && company?.can.webhookByHand && (
          <p className="text-sm">
            {t('settings.webhook_url')} <bdi className="break-all font-mono">{settings.webhookUrl}</bdi>
          </p>
        )}
        {current &&
          settings.missing.map((key) => {
            const field = company?.fields.find((entry) => entry.key === key)
            return (
              field && (
                <p key={key} className="rounded-control bg-warn-soft p-2 text-warn">
                  {t(`settings.missing.${field.need === 'callback' ? 'callback' : 'pay'}`, {
                    field: words(field.label),
                  })}
                </p>
              )
            )
          })}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" busy={save.isPending}>
            {t('common:save')}
          </Button>
          {current && settings.provider && (
            <Button
              variant="secondary"
              busy={check.isPending}
              onClick={() => check.mutate({ body: {} }, { onError: (e) => toast('error', errorText(e)) })}
            >
              {t('settings.check')}
            </Button>
          )}
        </div>
        {check.data && <KeyCheck result={check.data} company={company} />}
      </form>
    </Card>
  )
}

/** Ways to pay that stand beside the card company, each switched on by itself. */
function Beside({ settings }: { settings: GatewaySettings }) {
  const t = useT('payments')
  return (
    <Card title={t('settings.beside')}>
      <p className="text-ink-soft">{t('settings.beside_intro')}</p>
      <div className="grid gap-3">
        {settings.companies
          .filter((company) => company.kind !== 'card')
          .map((company) => (
            <OneBeside
              key={company.id}
              company={company}
              on={settings.beside.find((entry) => entry.provider === company.id)}
            />
          ))}
      </div>
    </Card>
  )
}

function OneBeside({
  company,
  on,
}: {
  company: GatewaySettings['companies'][number]
  on: GatewaySettings['beside'][number] | undefined
}) {
  const t = useT('payments')
  const toast = useToast()
  const { lang } = useI18n()
  const [typed, setTyped] = useState<Record<string, string>>({})
  const [testMode, setTestMode] = useState(on?.testMode ?? false)
  const check = useAction(paymentsApi.checkGateway)
  const keyError = useKeyError(company)
  // The form exists only once it is opened, so that nothing hidden is on the page.
  const [open, setOpen] = useState(false)
  const save = useAction(paymentsApi.saveGateway, {
    refreshes: [paymentsApi.gateway],
    onDone: (saved) => {
      setTyped({})
      toast('done', t('settings.saved'))
      if (saved.beside.some((entry) => entry.provider === company.id)) {
        check.mutate({ body: { provider: company.id } })
      }
    },
  })
  const onError = (e: unknown) => toast('error', keyError(e))
  const value = (key: string) => typed[key] ?? on?.values[key] ?? ''
  return (
    <details
      className="rounded-control border border-line p-3"
      data-way={company.id}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="min-h-10 cursor-pointer font-semibold">
        {company.name[lang]}
        {on && <span className="ms-2 text-good">{t('settings.on')}</span>}
      </summary>
      {open && (
        <form
          aria-label={company.name[lang]}
          className="mt-2 grid gap-3"
          onSubmit={(event) => {
            event.preventDefault()
            const fields = Object.fromEntries(company.fields.map((field) => [field.key, value(field.key)]))
            save.mutate({ body: { provider: company.id, testMode, fields } }, { onError })
          }}
        >
          {!company.confirmed && (
            <p className="rounded-control bg-warn-soft p-2 text-warn">{t('settings.not_tried')}</p>
          )}
          {company.fields.map((field) => (
            <TextField
              key={field.key}
              label={field.label[lang]}
              hint={
                [field.hint?.[lang], on?.saved.includes(field.key) && t('settings.secret_saved')]
                  .filter(Boolean)
                  .join(' · ') || undefined
              }
              type={field.secret ? 'password' : 'text'}
              dir="ltr"
              autoComplete="off"
              value={value(field.key)}
              onChange={(e) => setTyped({ ...typed, [field.key]: e.target.value })}
            />
          ))}
          <CheckboxField label={t('settings.test_mode')} checked={testMode} onChange={setTestMode} />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" busy={save.isPending}>
              {t('common:save')}
            </Button>
            {on && (
              <Button
                variant="secondary"
                onClick={() => save.mutate({ body: { provider: company.id, off: true } }, { onError })}
              >
                {t('settings.switch_off')}
              </Button>
            )}
          </div>
          {on && check.data && <KeyCheck result={check.data} company={company} />}
        </form>
      )}
    </details>
  )
}
