import { catalogApi, type NightSettings, type NightSettingsView, nightlifeApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Button,
  Card,
  CheckboxField,
  ChipGroup,
  ExportButton,
  LinkButton,
  MoneyField,
  PageHeader,
  QueryView,
  SelectField,
  TextArea,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

export default function NightSettingsPage() {
  const t = useT('nightlife')
  const view = useApi(nightlifeApi.settings)
  return (
    <>
      <PageHeader title={t('settings.title')} intro={t('settings.intro')} />
      <QueryView query={view}>{(data) => <Form view={data} />}</QueryView>
    </>
  )
}

const digits = (v: string) => Number(v.replace(/\D/g, '') || 0)

function Form({ view }: { view: NightSettingsView }) {
  const t = useT('nightlife')
  const localName = useLocalName()
  const { branch, can } = useSession()
  const toast = useToast()
  const errorText = useErrorText('nightlife')
  const menu = useApi(catalogApi.sellableMenu, { query: { channel: 'counter' } })
  const [settings, setSettings] = useState<NightSettings>(view.settings)
  const [flavours, setFlavours] = useState(view.settings.flavours.join('\n'))
  const [zones, setZones] = useState(view.settings.shishaZones.map((z) => `${z.name}, ${z.seats}`).join('\n'))
  const set = (change: Partial<NightSettings>) => setSettings((s) => ({ ...s, ...change }))
  const save = useAction(nightlifeApi.saveSettings, {
    refreshes: [nightlifeApi.settings],
    onDone: () => toast('done', t('common:saved')),
  })
  const priced = (menu.data?.items ?? []).filter((i) => i.soldBy === 'open')
  const sets = (menu.data?.items ?? []).filter((i) => i.comboSteps.length > 0)
  const items = [
    { value: '', label: t('settings.no_item') },
    ...priced.map((i) => ({ value: i.id, label: localName(i) })),
  ]
  const number = (
    key:
      | 'tokenLimit'
      | 'shishaSeats'
      | 'coalEveryMinutes'
      | 'sessionMinutes'
      | 'bottleDays'
      | 'licensedInside'
      | 'lastCallMinutes',
    label: string,
  ) => (
    <TextField
      label={label}
      dir="ltr"
      inputMode="numeric"
      value={settings[key]}
      onChange={(e) => set({ [key]: digits(e.target.value) })}
    />
  )
  return (
    <div className="grid max-w-2xl gap-5">
      {view.dry && (
        <p className="rounded-card border border-line bg-warn-soft p-3 text-warn">{t('settings.dry')}</p>
      )}
      {view.minAge !== null && <p className="font-medium">{t('settings.age', { age: view.minAge })}</p>}
      {view.minAge !== null && (
        <CheckboxField
          label={t('settings.require_id')}
          checked={settings.requireId}
          onChange={(requireId) => set({ requireId })}
        />
      )}
      {branch.emirate === 'RAK' && (
        <CheckboxField
          label={t('settings.rak')}
          checked={settings.rakAge18}
          onChange={(rakAge18) => set({ rakAge18 })}
        />
      )}
      <Card title={t('settings.money')}>
        <div className="grid gap-3">
          <SelectField
            label={t('settings.entry_item')}
            hint={t('settings.item_hint')}
            value={settings.entryItemId ?? ''}
            onChange={(e) => set({ entryItemId: e.target.value || null })}
            options={items}
          />
          <SelectField
            label={t('settings.shortfall_item')}
            value={settings.shortfallItemId ?? ''}
            onChange={(e) => set({ shortfallItemId: e.target.value || null })}
            options={items}
          />
          {menu.data && priced.length === 0 && (
            <div>
              <LinkButton variant="secondary" to="/menu/items">
                {t('settings.add_item')}
              </LinkButton>
            </div>
          )}
          <SelectField
            label={t('settings.rule')}
            value={settings.shortfallRule}
            onChange={(e) => set({ shortfallRule: e.target.value as NightSettings['shortfallRule'] })}
            options={[
              { value: 'charge', label: t('settings.rule.charge') },
              { value: 'waive', label: t('settings.rule.waive') },
            ]}
          />
          <SelectField
            label={t('settings.credit_alcohol')}
            hint={t('settings.credit_alcohol_hint')}
            value={settings.creditForAlcohol}
            onChange={(e) => set({ creditForAlcohol: e.target.value as NightSettings['creditForAlcohol'] })}
            options={(['unasked', 'allow', 'block'] as const).map((v) => ({
              value: v,
              label: t(`settings.credit_alcohol.${v}`),
            }))}
          />
          <SelectField
            label={t('settings.hold')}
            value={settings.holdProvider}
            onChange={(e) => set({ holdProvider: e.target.value as NightSettings['holdProvider'] })}
            options={[
              { value: 'manual', label: t('settings.hold.manual') },
              ...(view.testHoldAvailable ? [{ value: 'test', label: t('settings.hold.test') }] : []),
            ]}
          />
        </div>
      </Card>
      <Card title={t('packages.title')}>
        <div className="grid gap-2">
          <p className="text-sm text-ink-soft">{t('packages.hint')}</p>
          {sets.length === 0 ? (
            <div>
              <LinkButton variant="secondary" to="/menu/items">
                {t('packages.make')}
              </LinkButton>
            </div>
          ) : (
            <ChipGroup
              label={t('packages.title')}
              options={sets.map((i) => ({ value: i.id, label: localName(i) }))}
              value={settings.packageItemIds}
              onChange={(packageItemIds) => set({ packageItemIds })}
            />
          )}
        </div>
      </Card>
      <Card title={t('settings.comps')}>
        <div className="grid gap-3">
          <MoneyField
            label={t('settings.comp_limit')}
            value={settings.compLimitFils}
            onChange={(v) => set({ compLimitFils: v ?? 0 })}
          />
          {number('tokenLimit', t('settings.tokens'))}
          <MoneyField
            label={t('settings.token_max')}
            value={settings.tokenMaxFils}
            onChange={(v) => set({ tokenMaxFils: v ?? 0 })}
          />
          <p className="text-sm text-ink-soft">{t('comp.not_towards_minimum')}</p>
        </div>
      </Card>
      <Card title={t('settings.licence')}>
        <div className="grid gap-1">
          {number('licensedInside', t('settings.licensed_inside'))}
          <p className="text-sm text-ink-soft">{t('settings.licensed_hint')}</p>
          {number('lastCallMinutes', t('settings.last_call'))}
          <p className="text-sm text-ink-soft">{t('settings.last_call_hint')}</p>
          <TextField
            label={t('settings.taxi')}
            value={settings.taxiPhone}
            dir="ltr"
            inputMode="tel"
            onChange={(e) => set({ taxiPhone: e.target.value })}
          />
        </div>
      </Card>
      <Card title={t('settings.shisha')}>
        <div className="grid gap-3">
          {number('shishaSeats', t('settings.seats'))}
          <TextArea
            label={t('settings.zones')}
            hint={t('settings.zones_hint')}
            value={zones}
            onChange={(e) => setZones(e.target.value)}
          />
          {number('coalEveryMinutes', t('settings.coal'))}
          {number('sessionMinutes', t('settings.session'))}
          <MoneyField
            label={t('settings.shisha_deposit')}
            value={settings.shishaDepositFils}
            onChange={(v) => set({ shishaDepositFils: v ?? 0 })}
          />
          <TextArea
            label={t('settings.flavours')}
            value={flavours}
            onChange={(e) => setFlavours(e.target.value)}
          />
        </div>
      </Card>
      <Card title={t('settings.other')}>{number('bottleDays', t('settings.bottle_days'))}</Card>
      <Card title={t('relief.title')}>
        <div className="grid gap-3">
          <CheckboxField
            label={t('relief.claim')}
            checked={settings.walkOutVatRelief}
            onChange={(walkOutVatRelief) => set({ walkOutVatRelief })}
          />
          <p className="text-sm text-ink-soft">{t('relief.hint')}</p>
          {view.settings.walkOutVatRelief && can('nightlife.reports') && <ReliefList />}
        </div>
      </Card>
      <div>
        <Button
          busy={save.isPending}
          onClick={() =>
            save.mutate(
              {
                body: {
                  ...settings,
                  shishaZones: zonesOf(zones),
                  flavours: flavours
                    .split('\n')
                    .map((f) => f.trim())
                    .filter(Boolean),
                },
              },
              { onError: (e) => toast('error', errorText(e)) },
            )
          }
        >
          {t('settings.save')}
        </Button>
      </div>
    </div>
  )
}

function ReliefList() {
  const t = useT('nightlife')
  const format = useFormat()
  const list = useApi(nightlifeApi.vatRelief, { live: ['nightlife'] })
  const told = useAction(nightlifeApi.debtorTold, { refreshes: [nightlifeApi.vatRelief] })
  return (
    <QueryView query={list}>
      {(all) =>
        all.length === 0 ? (
          <p className="text-ink-soft">{t('relief.empty')}</p>
        ) : (
          <div className="grid gap-2">
            <ExportButton
              fileName="vat-relief"
              rows={all}
              columns={[
                { header: t('entry.name'), value: (r) => r.name },
                { header: t('relief.supplied'), value: (r) => r.suppliedOn },
                { header: t('relief.amount'), value: (r) => r.amountFils / 100 },
                { header: t('relief.vat'), value: (r) => r.vatFils / 100 },
                { header: t('relief.from'), value: (r) => r.from },
              ]}
            />
            <ul className="grid gap-2">
              {all.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    {r.name} · {t('relief.vat')} <span className="num">{format.money(r.vatFils)}</span> ·{' '}
                    {r.ready ? t('relief.ready') : t('relief.not_before', { date: format.date(r.from) })}
                  </span>
                  {r.toldOn === null ? (
                    <Button variant="secondary" onClick={() => told.mutate({ params: { id: r.id } })}>
                      {t('relief.told')}
                    </Button>
                  ) : (
                    <span className="text-sm text-ink-soft">
                      {t('relief.told_on', { date: format.date(r.toldOn) })}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )
      }
    </QueryView>
  )
}

/** "Terrace, 12" a line, with a comma of either language. A line without a number of seats is left out. */
function zonesOf(text: string): NightSettings['shishaZones'] {
  return text.split('\n').flatMap((line) => {
    const [name = '', seats = ''] = line.split(/[,،]/).map((part) => part.trim())
    return name && Number(seats) > 0 ? [{ name, seats: Math.floor(Number(seats)) }] : []
  })
}
