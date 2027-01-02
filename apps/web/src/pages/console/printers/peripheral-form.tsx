import {
  Channel,
  Connection,
  devicesApi,
  type Hardware,
  orderingApi,
  type Peripheral,
  type PeripheralInput,
  PeripheralKind,
  PrepArea,
  type PrintRoute,
  PrintUse,
} from '@mubinflow/contracts'
import { type FormEvent, useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { Button, CheckboxField, ChipGroup, Dialog, SelectField, TextField, useErrorText } from '@/shared/ui'

/** A maker's words, in the shape names come in. */
const words = (w: { en: string; ar: string }) => ({ name: w.en, nameAr: w.ar })

const emptyRoute = (use: PrintUse): PrintRoute => ({
  use,
  stationIds: [],
  areas: [],
  channels: [],
  tillIds: [],
  copies: 1,
})

const start = (current: Peripheral | null): PeripheralInput => {
  if (current) {
    const {
      id: _id,
      status: _status,
      statusAt: _at,
      lastPrintedAt: _printed,
      saved: _saved,
      ...input
    } = current
    return input
  }
  return {
    kind: 'printer',
    name: '',
    connection: 'network',
    address: '',
    bridgeId: null,
    widthDots: 576,
    cuts: true,
    drawer: false,
    spareId: null,
    tillId: null,
    provider: null,
    fields: {},
    testMode: false,
    routes: [],
  }
}

export function PeripheralForm({
  hardware,
  current,
  onClose,
}: {
  hardware: Hardware
  current: Peripheral | null
  onClose: () => void
}) {
  const t = useT('devices')
  const ordering = useT('ordering')
  const localName = useLocalName()
  const errorText = useErrorText('devices')
  const [form, setForm] = useState(() => start(current))
  const set = (change: Partial<PeripheralInput>) => setForm((f) => ({ ...f, ...change }))
  const stations = useApi(orderingApi.stations)
  const refreshes = [devicesApi.hardware]
  const add = useAction(devicesApi.addPeripheral, { refreshes, onDone: onClose })
  const update = useAction(devicesApi.updatePeripheral, { refreshes, onDone: onClose })
  const error = add.error ?? update.error
  const printer = form.kind === 'printer'
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (current) update.mutate({ params: { id: current.id }, body: form })
    else add.mutate({ body: form })
  }
  const found = hardware.bridges.flatMap((b) => b.found.map((f) => ({ ...f, bridgeId: b.id })))
  const route = (use: PrintUse) => form.routes.find((r) => r.use === use)
  const setRoute = (use: PrintUse, change: Partial<PrintRoute> | null) =>
    set({
      routes:
        change === null
          ? form.routes.filter((r) => r.use !== use)
          : route(use)
            ? form.routes.map((r) => (r.use === use ? { ...r, ...change } : r))
            : [...form.routes, { ...emptyRoute(use), ...change }],
    })
  const maker = hardware.makers.find((m) => m.id === form.provider)
  const terminal = form.kind === 'terminal'
  /** A card machine says itself how it is found. */
  const pickMaker = (provider: string) => {
    const chosen = hardware.makers.find((m) => m.id === provider)
    set({
      provider,
      fields: {},
      testMode: false,
      connection: provider === 'test' ? 'test' : 'network',
      ...(chosen?.reach === 'cloud' ? { address: '' } : {}),
    })
  }
  const tills = hardware.tills.map((d) => ({ value: d.id, label: d.name }))
  // A transmitter is not a printer the computer knows by name.
  const connections = Connection.options.filter((c) => form.kind !== 'pager' || c !== 'system')

  return (
    <Dialog
      open
      kind="panel"
      onClose={onClose}
      title={current ? t('edit_title', { name: current.name }) : t('add')}
      footer={
        <Button
          type="submit"
          form="peripheral"
          busy={add.isPending || update.isPending}
          disabled={!form.name.trim()}
        >
          {t('common:save')}
        </Button>
      }
    >
      <form id="peripheral" onSubmit={submit} className="grid gap-4">
        {!current && (
          <SelectField
            label={t('field.kind')}
            value={form.kind}
            onChange={(e) => {
              const kind = PeripheralKind.parse(e.target.value)
              const first = hardware.makers[0]?.id ?? null
              set({
                kind,
                provider: kind === 'terminal' ? first : null,
                ...(kind === 'terminal' && first === 'test' ? { connection: 'test' as const } : {}),
                routes: [],
              })
            }}
            options={PeripheralKind.options.map((k) => ({ value: k, label: t(`kind.${k}`) }))}
          />
        )}
        <TextField
          label={t('field.name')}
          value={form.name}
          onChange={(e) => set({ name: e.target.value })}
        />
        {terminal && (
          <>
            <SelectField
              label={t('field.provider')}
              value={form.provider ?? ''}
              onChange={(e) => pickMaker(e.target.value)}
              options={hardware.makers.map((m) => ({ value: m.id, label: localName(words(m.name)) }))}
              hint={t('terminal.by_hand')}
            />
            <p className="text-sm text-ink-soft">{t('terminal.not_public')}</p>
            {maker && !maker.confirmed && (
              <p className="rounded-card bg-warn-soft p-3">{t('terminal.untried')}</p>
            )}
            {maker?.fields.map((field) =>
              field.options ? (
                <SelectField
                  key={field.key}
                  label={localName(words(field.label))}
                  value={form.fields?.[field.key] ?? ''}
                  placeholder={t('field.choose')}
                  onChange={(e) => set({ fields: { ...form.fields, [field.key]: e.target.value } })}
                  options={field.options.map((o) => ({ value: o.value, label: localName(words(o.label)) }))}
                />
              ) : (
                <TextField
                  key={field.key}
                  label={localName(words(field.label))}
                  type={field.secret ? 'password' : 'text'}
                  autoComplete="off"
                  dir="ltr"
                  value={form.fields?.[field.key] ?? ''}
                  hint={
                    current?.saved.includes(field.key)
                      ? t('terminal.kept')
                      : field.hint
                        ? localName(words(field.hint))
                        : undefined
                  }
                  onChange={(e) => set({ fields: { ...form.fields, [field.key]: e.target.value } })}
                />
              ),
            )}
            {maker?.reach === 'cloud' && (
              <CheckboxField
                label={t('terminal.test_mode')}
                checked={form.testMode ?? false}
                onChange={(testMode) => set({ testMode })}
              />
            )}
          </>
        )}
        {!terminal && (
          <SelectField
            label={t('field.connection')}
            value={form.connection}
            onChange={(e) => set({ connection: Connection.parse(e.target.value) })}
            options={connections.map((c) => ({ value: c, label: t(`connection.${c}`) }))}
            hint={printer && form.connection === 'test' ? t('field.practice_hint') : undefined}
          />
        )}
        {form.connection !== 'test' && maker?.reach !== 'cloud' && (
          <>
            {printer && found.length > 0 && (
              <SelectField
                label={t('field.found')}
                value=""
                placeholder={t('field.found_choose')}
                onChange={(e) => {
                  const pick = found[Number(e.target.value)]
                  if (pick) {
                    set({
                      connection: pick.connection,
                      address: pick.address,
                      bridgeId: pick.bridgeId,
                      name: form.name || pick.name,
                    })
                  }
                }}
                options={found.map((f, i) => ({ value: String(i), label: f.name }))}
              />
            )}
            <TextField
              label={t('field.address')}
              hint={t('field.address_hint')}
              dir="ltr"
              value={form.address}
              onChange={(e) => set({ address: e.target.value.trim() })}
            />
          </>
        )}
        {hardware.bridges.length > 1 && (
          <SelectField
            label={t('field.bridge')}
            value={form.bridgeId ?? ''}
            placeholder={t('field.any_bridge')}
            onChange={(e) => set({ bridgeId: e.target.value || null })}
            options={hardware.bridges.map((b) => ({ value: b.id, label: b.name }))}
          />
        )}
        {!printer && (
          <SelectField
            label={t('field.till')}
            value={form.tillId ?? ''}
            placeholder={t('field.any_till')}
            onChange={(e) => set({ tillId: e.target.value || null })}
            options={
              // A card machine may also stand at a kiosk tablet.
              terminal ? [...tills, ...hardware.screens.map((d) => ({ value: d.id, label: d.name }))] : tills
            }
          />
        )}
        {printer && (
          <>
            <SelectField
              label={t('field.width')}
              value={String(form.widthDots)}
              onChange={(e) => set({ widthDots: Number(e.target.value) as 576 | 384 })}
              options={[576, 384].map((w) => ({ value: String(w), label: t(`width.${w}`) }))}
            />
            <CheckboxField label={t('field.cuts')} checked={form.cuts} onChange={(cuts) => set({ cuts })} />
            <CheckboxField
              label={t('field.drawer')}
              checked={form.drawer}
              onChange={(drawer) => set({ drawer })}
            />
            <SelectField
              label={t('field.spare')}
              value={form.spareId ?? ''}
              placeholder={t('field.none')}
              onChange={(e) => set({ spareId: e.target.value || null })}
              options={hardware.peripherals
                .filter((p) => p.kind === 'printer' && p.id !== current?.id)
                .map((p) => ({ value: p.id, label: p.name }))}
            />
            <fieldset className="grid gap-3">
              <legend className="mb-1 font-semibold">{t('field.prints')}</legend>
              {PrintUse.options.map((use) => {
                const chosen = route(use)
                return (
                  <div key={use} className="grid gap-3">
                    <CheckboxField
                      label={t(`use.${use}`)}
                      checked={chosen !== undefined}
                      onChange={(on) => setRoute(use, on ? {} : null)}
                    />
                    {chosen && use === 'kitchen' && (
                      <div className="grid gap-3 border-s-2 border-line ps-4">
                        {(stations.data?.length ?? 0) > 0 && (
                          <ChipGroup
                            label={t('field.stations')}
                            value={chosen.stationIds}
                            onChange={(stationIds) => setRoute(use, { stationIds })}
                            options={(stations.data ?? []).map((s) => ({ value: s.id, label: localName(s) }))}
                          />
                        )}
                        <ChipGroup
                          label={t('field.areas')}
                          value={chosen.areas}
                          onChange={(areas) => setRoute(use, { areas: areas.map((a) => PrepArea.parse(a)) })}
                          options={PrepArea.options
                            .filter((a) => a !== 'none')
                            .map((a) => ({ value: a, label: ordering(`area.${a}`) }))}
                        />
                        <ChipGroup
                          label={t('field.channels')}
                          value={chosen.channels}
                          onChange={(channels) =>
                            setRoute(use, { channels: channels.map((c) => Channel.parse(c)) })
                          }
                          options={Channel.options.map((c) => ({
                            value: c,
                            label: ordering(`channel.${c}`),
                          }))}
                        />
                      </div>
                    )}
                    {chosen && use !== 'kitchen' && tills.length > 1 && (
                      <div className="border-s-2 border-line ps-4">
                        <ChipGroup
                          label={t('field.tills')}
                          value={chosen.tillIds}
                          onChange={(tillIds) => setRoute(use, { tillIds })}
                          options={tills}
                        />
                      </div>
                    )}
                    {chosen && (use === 'kitchen' || use === 'receipt') && (
                      <SelectField
                        className="ps-4"
                        label={t('field.copies')}
                        value={String(chosen.copies)}
                        onChange={(e) => setRoute(use, { copies: Number(e.target.value) })}
                        options={[1, 2, 3].map((n) => ({ value: String(n), label: String(n) }))}
                      />
                    )}
                  </div>
                )
              })}
            </fieldset>
          </>
        )}
        {error && (
          <p role="alert" className="text-danger">
            {errorText(error)}
          </p>
        )}
      </form>
    </Dialog>
  )
}
