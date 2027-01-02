import { type Channel, type FeeSettings, type TaxChoices, taxApi } from '@mubinflow/contracts'
import { computeTax, type Fils } from '@mubinflow/core'
import { type FormEvent, useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Button,
  Card,
  CheckboxField,
  ChipGroup,
  MoneyField,
  PageHeader,
  QueryView,
  SelectField,
  Table,
  TextField,
  Toggle,
  useErrorText,
  useToast,
} from '@/shared/ui'

const CHANNELS: Channel[] = [
  'waiter',
  'counter',
  'kiosk',
  'table_qr',
  'web',
  'takeaway',
  'phone',
  'own_delivery',
  'aggregator',
]

export default function ChargesPage() {
  const t = useT('tax')
  const localName = useLocalName()
  const { branch } = useSession()
  const query = useApi(taxApi.feeSettings, { live: ['tax'] })
  return (
    <>
      <PageHeader title={t('charges.title')} intro={t('charges.intro', { branch: localName(branch) })} />
      <QueryView query={query}>{(settings) => <Form key={branch.id} settings={settings} />}</QueryView>
      <Choices />
    </>
  )
}

/** What the tax rules leave open: asked, never guessed. */
function Choices() {
  const t = useT('tax')
  const toast = useToast()
  const errorText = useErrorText('tax')
  const may = useSession().can('tax.manage_settings')
  const query = useApi(taxApi.choices, { live: ['tax'] })
  const save = useAction(taxApi.saveChoices, {
    refreshes: [taxApi.choices],
    onDone: () => toast('done', t('common:saved')),
  })
  const data = query.data
  if (!data) return null
  const put = (change: Partial<TaxChoices>) =>
    save.mutate({ body: { ...data, ...change } }, { onError: (err) => toast('error', errorText(err)) })
  return (
    <div className="mt-4">
      <Card title={t('choices.title')}>
        <div className="grid gap-4">
          <p className="text-sm text-ink-soft">{t('choices.why')}</p>
          <SelectField
            label={t('choices.staff_meal')}
            hint={t('choices.staff_meal_why')}
            disabled={!may}
            value={data.staffMealVat}
            onChange={(e) => put({ staffMealVat: e.target.value as TaxChoices['staffMealVat'] })}
            options={(['unasked', 'charge', 'none'] as const).map((v) => ({
              value: v,
              label: t(`choices.staff_meal_${v}`),
            }))}
          />
          <SelectField
            label={t('choices.composite')}
            hint={t('choices.composite_why')}
            disabled={!may}
            value={data.compositeSupply}
            onChange={(e) => put({ compositeSupply: e.target.value as TaxChoices['compositeSupply'] })}
            options={(['unasked', 'as_marked', 'main_part'] as const).map((v) => ({
              value: v,
              label: t(`choices.composite_${v}`),
            }))}
          />
          <SelectField
            label={t('choices.deposit')}
            hint={t('choices.deposit_why')}
            disabled={!may}
            value={data.depositInvoice}
            onChange={(e) => put({ depositInvoice: e.target.value as TaxChoices['depositInvoice'] })}
            options={(['unasked', 'at_use', 'at_receipt'] as const).map((v) => ({
              value: v,
              label: t(`choices.deposit_${v}`),
            }))}
          />
        </div>
      </Card>
    </div>
  )
}

const percentToBp = (text: string) => Math.round(Number(text.replace(',', '.') || 0) * 100)
const answer = (v: boolean | null) => (v === null ? '' : v ? 'yes' : 'no')

function Form({ settings }: { settings: FeeSettings }) {
  const t = useT('tax')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('tax')
  const may = useSession().can('tax.manage_settings')
  const now = settings.current
  const suggested = settings.suggestion?.rateBp ?? 0
  const feeBefore = now ? now.municipalityFeeBp : suggested
  const [service, setService] = useState(!!now && now.serviceChargeBp > 0)
  const [servicePct, setServicePct] = useState(String((now?.serviceChargeBp || 1_000) / 100))
  const [channels, setChannels] = useState<string[]>(now?.serviceChargeChannels ?? ['waiter'])
  const [feePct, setFeePct] = useState(String(feeBefore / 100))
  const [onService, setOnService] = useState(
    now && now.serviceChargeBp > 0 ? answer(now.feeOnServiceCharge) : '',
  )
  const [vatOnFee, setVatOnFee] = useState(now && now.municipalityFeeBp > 0 ? answer(now.vatOnFee) : '')
  const [basis, setBasis] = useState(now?.priceBasis === 'vat_inclusive' ? 'vat_inclusive' : 'all_inclusive')
  const [from, setFrom] = useState(settings.today)
  const [accepted, setAccepted] = useState(false)
  const [reliefFrom, setReliefFrom] = useState(now?.reliefFrom ?? '')
  const [reliefTo, setReliefTo] = useState(now?.reliefTo ?? '')
  const [freeFoodPct, setFreeFoodPct] = useState(
    now?.freeFoodAllowanceBp === null || now?.freeFoodAllowanceBp === undefined
      ? ''
      : String(now.freeFoodAllowanceBp / 100),
  )
  const sharjahHotel = settings.suggestion?.key === 'sharjah_municipality_fee'
  const localName = useLocalName()
  const [price, setPrice] = useState<Fils | null>(10_000)
  const save = useAction(taxApi.saveFeeSettings, {
    refreshes: [taxApi.feeSettings],
    onDone: () => toast('done', t('common:saved')),
  })

  const serviceBp = service ? percentToBp(servicePct) : 0
  const feeBp = percentToBp(feePct)
  const asksService = feeBp > 0 && serviceBp > 0
  const asksVat = feeBp > 0 && settings.vatRegistered
  const example = computeTax([{ id: 'x', amountFils: price ?? 0, vatCategory: 'S', chargeable: true }], {
    vatBp: settings.vatBp,
    serviceChargeBp: serviceBp,
    municipalityFeeBp: feeBp,
    feeOnServiceCharge: onService === 'yes',
    vatOnFee: vatOnFee === 'yes',
    priceBasis: basis as 'all_inclusive' | 'vat_inclusive',
  })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    save.mutate({
      body: {
        validFrom: from,
        serviceChargeBp: serviceBp,
        serviceChargeChannels: service ? (channels as Channel[]) : [],
        municipalityFeeBp: feeBp,
        feeOnServiceCharge: asksService ? (onService ? onService === 'yes' : null) : false,
        vatOnFee: asksVat ? (vatOnFee ? vatOnFee === 'yes' : null) : false,
        priceBasis: basis as 'all_inclusive' | 'vat_inclusive',
        acceptServiceChargeWarning: accepted,
        reliefFrom: reliefFrom || null,
        reliefTo: (reliefFrom && reliefTo) || null,
        freeFoodAllowanceBp: sharjahHotel && freeFoodPct !== '' ? percentToBp(freeFoodPct) : null,
      },
    })
  }
  const yesNo = [
    { value: '', label: t('charges.choose') },
    { value: 'yes', label: t('common:yes') },
    { value: 'no', label: t('common:no') },
  ]
  const line = (label: string, fils: number, strong = false) => (
    <div
      className={
        strong ? 'flex justify-between border-t border-line pt-2 font-semibold' : 'flex justify-between'
      }
    >
      <dt>{label}</dt>
      <dd className="num">{format.money(fils)}</dd>
    </div>
  )
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <form onSubmit={submit} className="grid gap-5">
        <Card title={t('charges.fee_title')}>
          <div className="grid gap-4">
            <p className="text-ink-soft">
              {settings.suggestion
                ? settings.suggestion.rateBp === null
                  ? t('charges.fee_unknown')
                  : t(`charges.fee_${settings.suggestion.confidence}`, {
                      rate: format.percent(settings.suggestion.rateBp),
                    })
                : t('charges.fee_none')}
            </p>
            {settings.suggestion && (
              <p className="text-sm text-ink-soft">
                {t('charges.paid_to', { authority: localName(settings.suggestion.authority) })}
              </p>
            )}
            <TextField
              label={t('charges.fee_rate')}
              inputMode="decimal"
              dir="ltr"
              value={feePct}
              disabled={!may}
              onChange={(e) => setFeePct(e.target.value)}
            />
            {feeBp > 0 && (
              <div className="grid gap-3 sm:grid-cols-2">
                <TextField
                  label={t('charges.relief_from')}
                  hint={t('charges.relief_why')}
                  type="date"
                  value={reliefFrom}
                  disabled={!may}
                  onChange={(e) => setReliefFrom(e.target.value)}
                />
                <TextField
                  label={t('charges.relief_to')}
                  type="date"
                  min={reliefFrom}
                  value={reliefTo}
                  disabled={!may || !reliefFrom}
                  onChange={(e) => setReliefTo(e.target.value)}
                />
              </div>
            )}
            {sharjahHotel && (
              <TextField
                label={t('charges.free_food')}
                hint={t('charges.free_food_why')}
                inputMode="decimal"
                dir="ltr"
                value={freeFoodPct}
                disabled={!may}
                onChange={(e) => setFreeFoodPct(e.target.value)}
              />
            )}
            {asksVat && (
              <SelectField
                label={t('charges.vat_on_fee')}
                hint={t('charges.vat_on_fee_why')}
                value={vatOnFee}
                disabled={!may}
                onChange={(e) => setVatOnFee(e.target.value)}
                options={yesNo}
              />
            )}
            {asksService && (
              <SelectField
                label={t('charges.fee_on_service')}
                hint={t('charges.fee_on_service_why')}
                value={onService}
                disabled={!may}
                onChange={(e) => setOnService(e.target.value)}
                options={yesNo}
              />
            )}
          </div>
        </Card>
        <Card title={t('charges.service_title')}>
          <div className="grid gap-4">
            <Toggle label={t('charges.service_on')} checked={service} onChange={setService} disabled={!may} />
            {service && (
              <>
                {settings.serviceChargeWarning && (
                  <div className="grid gap-2 rounded-control bg-warn-soft p-3">
                    <p className="text-warn">{t('charges.service_warning')}</p>
                    <CheckboxField
                      label={t('charges.service_accept')}
                      checked={accepted}
                      onChange={setAccepted}
                      disabled={!may}
                    />
                  </div>
                )}
                <TextField
                  label={t('charges.service_rate')}
                  inputMode="decimal"
                  dir="ltr"
                  value={servicePct}
                  disabled={!may}
                  onChange={(e) => setServicePct(e.target.value)}
                />
                <ChipGroup
                  label={t('charges.service_channels')}
                  value={channels}
                  onChange={setChannels}
                  options={CHANNELS.map((c) => ({ value: c, label: t(`channel.${c}`), disabled: !may }))}
                />
              </>
            )}
          </div>
        </Card>
        <Card title={t('charges.prices_title')}>
          <div className="grid gap-4">
            <SelectField
              label={t('charges.basis')}
              hint={t(`charges.basis_${basis}_hint`)}
              value={basis}
              disabled={!may}
              onChange={(e) => setBasis(e.target.value)}
              options={['all_inclusive', 'vat_inclusive'].map((v) => ({
                value: v,
                label: t(`charges.basis_${v}`),
              }))}
            />
            <TextField
              label={t('charges.valid_from')}
              type="date"
              min={settings.today}
              value={from}
              disabled={!may}
              onChange={(e) => setFrom(e.target.value)}
            />
            {!settings.vatRegistered && <p className="text-ink-soft">{t('charges.not_registered')}</p>}
            {save.error && (
              <p role="alert" className="text-danger">
                {errorText(save.error)}
              </p>
            )}
            {may && (
              <div>
                <Button type="submit" busy={save.isPending}>
                  {t('charges.save')}
                </Button>
              </div>
            )}
          </div>
        </Card>
      </form>
      <div className="lg:sticky lg:top-4">
        <Card title={t('charges.example')}>
          <div className="grid gap-4">
            <MoneyField label={t('charges.menu_price')} value={price} onChange={setPrice} />
            <dl className="grid gap-1.5" data-testid="example-bill">
              {line(t('charges.your_price'), example.netFils)}
              {line(t('doc.service_charge'), example.serviceChargeFils)}
              {line(t('doc.fee'), example.municipalityFeeFils)}
              {line(t('invoices.vat'), settings.vatRegistered ? example.vatFils : 0)}
              {line(
                t('charges.guest_pays'),
                settings.vatRegistered ? example.totalFils : example.totalFils - example.vatFils,
                true,
              )}
            </dl>
          </div>
        </Card>
      </div>
      {settings.history.length > 0 && (
        <div className="lg:col-span-2">
          <h2 className="mb-2 font-semibold">{t('charges.history')}</h2>
          <Table
            caption={t('charges.history')}
            rows={settings.history}
            rowKey={(r) => r.validFrom}
            columns={[
              { key: 'from', header: t('charges.valid_from'), cell: (r) => format.date(r.validFrom) },
              {
                key: 'fee',
                header: t('doc.fee'),
                align: 'end',
                cell: (r) => format.percent(r.municipalityFeeBp),
              },
              {
                key: 'service',
                header: t('doc.service_charge'),
                align: 'end',
                cell: (r) => format.percent(r.serviceChargeBp),
              },
              {
                key: 'basis',
                header: t('charges.basis'),
                optional: true,
                cell: (r) => t(`charges.basis_${r.priceBasis}`),
              },
            ]}
          />
        </div>
      )}
    </div>
  )
}
