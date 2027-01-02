import {
  APP_KEYS,
  AppInput,
  type ConnectorInfo,
  channelsApi,
  type DeliveryAppAccount,
  type DeliveryAppKey,
} from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { ConnectorFields } from '@/features/connectors/connector-fields'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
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

const NAMES: Record<DeliveryAppKey, string> = {
  talabat: 'Talabat',
  deliveroo: 'Deliveroo',
  careem: 'Careem',
  noon: 'Noon',
  keeta: 'Keeta',
  smiles: 'Smiles',
  other: '',
}

export function SetupTab() {
  const t = useT('channels')
  const toast = useToast()
  const errorText = useErrorText('channels')
  const apps = useApi(channelsApi.apps, { live: ['channels'] })
  const [editing, setEditing] = useState<DeliveryAppAccount | 'new' | null>(null)
  const test = useAction(channelsApi.testOrder, {
    refreshes: [channelsApi.queue],
    onDone: () => toast('done', t('setup.test_sent')),
  })
  const add = (
    <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setEditing('new')}>
      {t('add_app')}
    </Button>
  )
  return (
    <QueryView query={apps}>
      {({ apps, companies, testAllowed }) => (
        <div className="grid gap-4">
          {apps.length === 0 ? (
            <EmptyState title={t('none_apps')} body={t('none_apps_body')} action={add} />
          ) : (
            <>
              <div>{add}</div>
              <Table
                caption={t('tab.setup')}
                rows={apps}
                rowKey={(a) => a.id}
                onOpen={setEditing}
                openLabel={(a) => t('setup.edit', { name: a.name })}
                columns={[
                  { key: 'name', header: t('setup.name'), cell: (a) => a.name },
                  {
                    key: 'mode',
                    header: t('setup.mode'),
                    cell: (a) =>
                      a.archived ? <Badge>{t('setup.archived')}</Badge> : t(`setup.mode.${a.mode}`),
                  },
                  {
                    key: 'test',
                    header: '',
                    cell: (a) =>
                      a.mode === 'test' && !a.archived ? (
                        <Button
                          variant="secondary"
                          onClick={(event) => {
                            event.stopPropagation()
                            test.mutate(
                              { params: { id: a.id } },
                              { onError: (e) => toast('error', errorText(e)) },
                            )
                          }}
                        >
                          {t('setup.test_order')}
                        </Button>
                      ) : null,
                  },
                ]}
              />
            </>
          )}
          {editing && (
            <AppDialog
              app={editing === 'new' ? null : editing}
              testAllowed={testAllowed}
              companies={companies}
              onClose={() => setEditing(null)}
            />
          )}
        </div>
      )}
    </QueryView>
  )
}

const START: Omit<AppInput, 'app' | 'name' | 'vatSeller' | 'mode'> = {
  storeRef: '',
  appCompany: null,
  rules: {
    autoAccept: false,
    autoMaxFils: 50_000,
    autoMaxCooking: 10,
    autoHoldNotes: true,
    autoHoldPrices: true,
    alertAfterMinutes: 2,
    lateAfterMinutes: 10,
    whenCutOff: 'refuse',
    packagingFils: 100,
  },
  terms: { commissionBp: 2_500, commissionOn: 'full_price', feePerOrderFils: 0 },
  pricing: { markupBp: 0, roundToFils: 25 },
  archived: false,
}

const percent = (bp: number) => String(bp / 100)
const basisPoints = (text: string) => Math.round(Number(text.replace(',', '.') || 0) * 100)

function AppDialog({
  app,
  testAllowed,
  companies,
  onClose,
}: {
  app: DeliveryAppAccount | null
  testAllowed: boolean
  companies: ConnectorInfo[]
  onClose: () => void
}) {
  const t = useT('channels')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('channels')
  const { lang } = useI18n()
  const [id] = useState(() => app?.id ?? newId())
  const from = app ?? START
  const [kind, setKind] = useState<DeliveryAppKey>(app?.app ?? 'talabat')
  const [name, setName] = useState(app?.name ?? NAMES.talabat)
  const [mode, setMode] = useState(app?.mode ?? 'by_hand')
  const [connector, setConnector] = useState(app?.connector ?? 'deliverect')
  const [fields, setFields] = useState(app?.values ?? {})
  const through = companies.find((c) => c.id === connector)
  const [storeRef, setStoreRef] = useState(from.storeRef ?? '')
  // Not filled in for anybody: it is what their contract says.
  const [vatSeller, setVatSeller] = useState<'' | 'restaurant' | 'app'>(app?.vatSeller ?? '')
  const [company, setCompany] = useState(app?.appCompany ?? { name: '', trn: '', address: '' })
  const [rules, setRules] = useState({ ...START.rules, ...app?.rules })
  const [commission, setCommission] = useState(percent(from.terms.commissionBp))
  const [commissionOn, setCommissionOn] = useState(from.terms.commissionOn)
  const [fee, setFee] = useState<number | null>(from.terms.feePerOrderFils)
  const [markup, setMarkup] = useState(percent(from.pricing.markupBp))
  const [round, setRound] = useState(String(from.pricing.roundToFils))
  const [archived, setArchived] = useState(app?.archived ?? false)
  /** The fields that stop it being saved, by their place in what is sent. */
  const [wrong, setWrong] = useState<ReadonlySet<string>>(new Set())
  const flag = (path: string) => (wrong.has(path) ? t('setup.check_field') : undefined)
  const save = useAction(channelsApi.saveApp, {
    refreshes: [channelsApi.apps, channelsApi.queue],
    onDone: () => {
      toast('done', t('saved'))
      onClose()
    },
  })
  const rule = <K extends keyof typeof rules>(key: K, value: (typeof rules)[K]) =>
    setRules({ ...rules, [key]: value })
  const number = (label: string, key: 'autoMaxCooking' | 'alertAfterMinutes' | 'lateAfterMinutes') => (
    <TextField
      label={label}
      type="number"
      min={1}
      value={String(rules[key])}
      onChange={(e) => rule(key, Number(e.target.value))}
    />
  )
  const submit = () => {
    const body = {
      app: kind,
      name,
      mode,
      ...(mode === 'connected' ? { connector, fields } : {}),
      storeRef,
      vatSeller: vatSeller || undefined,
      appCompany: vatSeller === 'app' ? company : null,
      rules,
      terms: { commissionBp: basisPoints(commission), commissionOn, feePerOrderFils: fee ?? 0 },
      pricing: { markupBp: basisPoints(markup), roundToFils: Number(round) || 1 },
      archived,
    }
    const checked = AppInput.safeParse(body)
    setWrong(new Set(checked.success ? [] : checked.error.issues.map((issue) => issue.path.join('.'))))
    if (!checked.success) return
    save.mutate({ params: { id }, body: checked.data }, { onError: (e) => toast('error', errorText(e)) })
  }
  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={app ? t('setup.edit', { name: app.name }) : t('add_app')}
      footer={
        <Button
          disabled={mode === 'connected' && Boolean(through?.partnerOnly)}
          busy={save.isPending}
          onClick={submit}
        >
          {t('save')}
        </Button>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label={t('setup.app')}
          value={kind}
          onChange={(e) => {
            const next = e.target.value as DeliveryAppKey
            if (name === NAMES[kind]) setName(NAMES[next])
            setKind(next)
          }}
          options={APP_KEYS.map((key) => ({ value: key, label: NAMES[key] || t('setup.other_app') }))}
        />
        <TextField
          label={t('setup.name')}
          value={name}
          error={flag('name')}
          onChange={(e) => setName(e.target.value)}
        />
        <SelectField
          label={t('setup.mode')}
          hint={
            mode === 'connected'
              ? ''
              : t(
                  kind === 'noon' || kind === 'smiles' || kind === 'other'
                    ? 'setup.no_route'
                    : 'setup.not_connected',
                )
          }
          value={mode}
          onChange={(e) => setMode(e.target.value as DeliveryAppAccount['mode'])}
          options={(['by_hand', 'connected', ...(testAllowed ? (['test'] as const) : [])] as const).map(
            (m) => ({ value: m, label: t(`setup.mode.${m}`) }),
          )}
        />
        {mode === 'connected' && (
          <div className="grid gap-3 sm:col-span-2">
            <SelectField
              label={t('setup.through')}
              value={connector}
              onChange={(e) => {
                setConnector(e.target.value)
                setFields(e.target.value === app?.connector ? app.values : {})
              }}
              options={companies.map((c) => ({ value: c.id, label: c.name[lang] }))}
            />
            {through?.partnerOnly ? (
              <p className="text-sm text-ink-soft">{through.note?.[lang]}</p>
            ) : (
              through && (
                <ConnectorFields
                  company={through}
                  values={fields}
                  saved={connector === app?.connector ? app.saved : []}
                  onChange={setFields}
                />
              )
            )}
            {app?.mode === 'connected' && app.webhookPath && (
              <TextField
                label={t('setup.webhook')}
                readOnly
                dir="ltr"
                value={`${window.location.origin}${app.webhookPath}`}
              />
            )}
          </div>
        )}
        <TextField
          label={t('setup.store_ref')}
          value={storeRef}
          onChange={(e) => setStoreRef(e.target.value)}
          dir="ltr"
        />
        <SelectField
          className="sm:col-span-2"
          label={t('setup.vat_seller')}
          hint={t('setup.vat_seller_hint')}
          error={flag('vatSeller')}
          value={vatSeller}
          onChange={(e) => setVatSeller(e.target.value as 'restaurant' | 'app')}
          placeholder="—"
          options={(['restaurant', 'app'] as const).map((v) => ({
            value: v,
            label: t(`setup.vat_seller.${v}`),
          }))}
        />
        {vatSeller === 'app' && (
          <>
            <TextField
              label={t('setup.company_name')}
              error={flag('appCompany.name')}
              value={company.name}
              onChange={(e) => setCompany({ ...company, name: e.target.value })}
            />
            <TextField
              label={t('setup.company_trn')}
              error={flag('appCompany.trn')}
              value={company.trn}
              dir="ltr"
              onChange={(e) => setCompany({ ...company, trn: e.target.value })}
            />
            <TextField
              className="sm:col-span-2"
              label={t('setup.company_address')}
              error={flag('appCompany.address')}
              value={company.address}
              onChange={(e) => setCompany({ ...company, address: e.target.value })}
            />
          </>
        )}
        <TextField
          label={t('setup.commission')}
          inputMode="decimal"
          dir="ltr"
          value={commission}
          onChange={(e) => setCommission(e.target.value)}
        />
        <SelectField
          label={t('setup.commission_on')}
          value={commissionOn}
          onChange={(e) => setCommissionOn(e.target.value as 'full_price' | 'after_discount')}
          options={(['full_price', 'after_discount'] as const).map((v) => ({
            value: v,
            label: t(`setup.commission_on.${v}`),
          }))}
        />
        <MoneyField label={t('setup.fee')} value={fee} onChange={setFee} />
        <MoneyField
          label={t('setup.packaging')}
          value={rules.packagingFils}
          onChange={(v) => rule('packagingFils', v ?? 0)}
        />
        <TextField
          label={t('setup.markup')}
          inputMode="decimal"
          dir="ltr"
          value={markup}
          onChange={(e) => setMarkup(e.target.value)}
        />
        <SelectField
          label={t('setup.round')}
          value={round}
          onChange={(e) => setRound(e.target.value)}
          options={[1, 25, 50, 100].map((v) => ({ value: String(v), label: format.money(v) }))}
        />
        <div className="sm:col-span-2">
          <CheckboxField
            label={t('setup.auto')}
            checked={rules.autoAccept}
            onChange={(v) => rule('autoAccept', v)}
          />
        </div>
        {rules.autoAccept && (
          <>
            <MoneyField
              label={t('setup.auto_max')}
              value={rules.autoMaxFils}
              onChange={(v) => rule('autoMaxFils', v ?? 0)}
            />
            {number(t('setup.auto_cooking'), 'autoMaxCooking')}
            <div className="sm:col-span-2">
              <CheckboxField
                label={t('setup.auto_notes')}
                checked={rules.autoHoldNotes}
                onChange={(v) => rule('autoHoldNotes', v)}
              />
              <CheckboxField
                label={t('setup.auto_prices')}
                checked={rules.autoHoldPrices ?? true}
                onChange={(v) => rule('autoHoldPrices', v)}
              />
            </div>
          </>
        )}
        {number(t('setup.alert_after'), 'alertAfterMinutes')}
        {number(t('setup.late_after'), 'lateAfterMinutes')}
        <SelectField
          className="sm:col-span-2"
          label={t('setup.cut_off')}
          value={rules.whenCutOff}
          onChange={(e) => rule('whenCutOff', e.target.value as 'refuse' | 'wait')}
          options={(['refuse', 'wait'] as const).map((v) => ({ value: v, label: t(`setup.cut_off.${v}`) }))}
        />
        {app && <CheckboxField label={t('setup.archived')} checked={archived} onChange={setArchived} />}
      </div>
    </Dialog>
  )
}
