import {
  catalogApi,
  HOTEL_PROVIDERS,
  type HotelPackage,
  type HotelProvider,
  hotelApi,
  ledgerApi,
  type RoomPosting,
} from '@mubinflow/contracts'
import { businessDay, type Fils, newId } from '@mubinflow/core'
import { type FormEvent, useState } from 'react'
import { useHasFeature } from '@/entities/account'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Card,
  CheckboxField,
  Dialog,
  EmptyState,
  ExportButton,
  MoneyField,
  PageHeader,
  PrintButton,
  QueryView,
  SelectField,
  Table,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

const TONES = {
  waiting: 'info',
  sent: 'good',
  failed: 'danger',
  by_hand: 'warn',
  dropped: 'neutral',
} as const

/** Money given back is a minus, on screen and in the file the hotel gets. */
const signed = (r: { kind: string; amountFils: number }) =>
  r.kind === 'reversal' ? -r.amountFils : r.amountFils

export default function HotelPage() {
  const t = useT('segments')
  const { branch } = useSession()
  // The business day: after midnight it is still yesterday's evening.
  const [day, setDay] = useState(() => businessDay(new Date(), branch.closingHour))
  const postings = useApi(hotelApi.postings, { query: { day }, live: ['segments'] })
  return (
    <>
      <PageHeader title={t('hotel.title')} intro={t('hotel.intro')} actions={<PrintButton />} />
      <div className="mb-4 w-52" data-no-print>
        <TextField
          label={t('day')}
          type="date"
          value={day}
          onChange={(e) => e.target.value && setDay(e.target.value)}
        />
      </div>
      <div className="grid gap-6">
        <QueryView query={postings}>{(rows) => <Postings rows={rows} day={day} />}</QueryView>
        <Settings />
      </div>
    </>
  )
}

function Postings({ rows, day }: { rows: RoomPosting[]; day: string }) {
  const t = useT('segments')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('segments')
  const retry = useAction(hotelApi.retryPosting, { refreshes: [hotelApi.postings] })
  const again = (id: string, byHand: boolean) =>
    retry.mutate({ params: { id }, body: { byHand } }, { onError: (e) => toast('error', errorText(e)) })
  if (rows.length === 0) return <EmptyState title={t('hotel.none')} body={t('hotel.none_body')} />
  // The hotel owes only what it took or is still to be given.
  const sum = rows
    .filter((r) => r.state !== 'failed' && r.state !== 'dropped')
    .reduce((s, r) => s + signed(r), 0)
  return (
    <div className="grid gap-3">
      <p className="font-semibold">{t('hotel.total', { amount: format.money(sum) })}</p>
      <Table
        caption={t('hotel.postings')}
        rows={rows}
        rowKey={(r) => r.id}
        columns={[
          { key: 'room', header: t('room.number'), cell: (r) => <span dir="ltr">{r.room}</span> },
          { key: 'guest', header: t('room.guest'), cell: (r) => r.guestName, optional: true },
          { key: 'kind', header: t('hotel.kind'), cell: (r) => t(`hotel.kind.${r.kind}`), optional: true },
          { key: 'time', header: t('time'), cell: (r) => format.time(r.at), optional: true },
          { key: 'amount', header: t('amount'), align: 'end', cell: (r) => format.money(signed(r)) },
          {
            key: 'state',
            header: t('state'),
            cell: (r) => (
              <div className="flex flex-wrap items-center gap-2">
                {r.packageBilled ? (
                  <Badge>{t('hotel.state.package')}</Badge>
                ) : (
                  <Badge tone={TONES[r.state]}>{t(`hotel.state.${r.state}`)}</Badge>
                )}
                {r.state === 'failed' && (
                  <>
                    <Button size="sm" variant="secondary" onClick={() => again(r.id, false)}>
                      {t('hotel.send_again')}
                    </Button>
                    <Button size="sm" variant="quiet" onClick={() => again(r.id, true)}>
                      {t('hotel.typed_by_hand')}
                    </Button>
                  </>
                )}
              </div>
            ),
          },
        ]}
      />
      <div>
        <ExportButton
          fileName={`rooms-${day}`}
          rows={rows}
          columns={[
            { header: t('room.number'), value: (r) => r.room },
            { header: t('room.guest'), value: (r) => r.guestName },
            { header: t('hotel.kind'), value: (r) => t(`hotel.kind.${r.kind}`) },
            { header: t('amount'), value: (r) => signed(r), kind: 'money' },
            { header: t('day'), value: (r) => r.day, kind: 'date' },
            { header: t('hotel.invoice'), value: (r) => r.invoiceNumber ?? '' },
            { header: t('state'), value: (r) => t(`hotel.state.${r.packageBilled ? 'package' : r.state}`) },
          ]}
        />
      </div>
    </div>
  )
}

/** Which account the hotel pays from: its statement and payments are with the other customer accounts. */
function HotelAccount({ accountId, unbookedFils }: { accountId: string | null; unbookedFils: number }) {
  const format = useFormat()
  const t = useT('segments')
  const toast = useToast()
  const errorText = useErrorText('segments')
  const name = useLocalName()
  const accounts = useApi(ledgerApi.houseAccountChoices, { live: ['ledger'] })
  const save = useAction(hotelApi.saveSettings, {
    refreshes: [hotelApi.settings],
    onDone: () => toast('done', t('common:saved')),
  })
  const book = useAction(hotelApi.bookEarlierCharges, {
    refreshes: [hotelApi.settings],
    onDone: () => toast('done', t('common:saved')),
  })
  return (
    <>
      <SelectField
        label={t('hotel.account')}
        hint={t('hotel.account_hint')}
        value={accountId ?? ''}
        onChange={(e) =>
          save.mutate(
            { body: { accountId: e.target.value || null } },
            { onError: (err) => toast('error', errorText(err)) },
          )
        }
        options={[
          { value: '', label: t('hotel.account_none') },
          ...(accounts.data ?? []).map((a) => ({ value: a.id, label: name(a) })),
        ]}
      />
      {unbookedFils > 0 && (
        <div className="grid justify-items-start gap-2">
          <p role="status" className="text-warn">
            {t('hotel.earlier', { amount: format.money(unbookedFils) })}
          </p>
          <Button
            variant="secondary"
            busy={book.isPending}
            onClick={() => book.mutate({}, { onError: (err) => toast('error', errorText(err)) })}
          >
            {t('hotel.earlier_book')}
          </Button>
        </div>
      )}
    </>
  )
}

function Settings() {
  const t = useT('segments')
  const toast = useToast()
  const errorText = useErrorText('segments')
  const name = useLocalName()
  const format = useFormat()
  const may = useSession().can('segments.setup')
  const settings = useApi(hotelApi.settings)
  const packages = useApi(hotelApi.packages, { live: ['segments'] })
  const save = useAction(hotelApi.saveSettings, {
    refreshes: [hotelApi.settings],
    onDone: () => toast('done', t('common:saved')),
  })
  const [editing, setEditing] = useState<HotelPackage | 'new' | null>(null)
  const has = useHasFeature()
  if (!may) return null
  return (
    <>
      <Card title={t('hotel.system')}>
        <QueryView query={settings}>
          {(data) => (
            <div className="grid max-w-md gap-3">
              <SelectField
                label={t('hotel.system')}
                hint={t('hotel.system_hint')}
                value={data.provider}
                onChange={(e) =>
                  save.mutate(
                    { body: { provider: e.target.value as HotelProvider } },
                    { onError: (err) => toast('error', errorText(err)) },
                  )
                }
                options={HOTEL_PROVIDERS.filter((p) => p !== 'test' || data.testAvailable).map((p) => ({
                  value: p,
                  label: t(`hotel.provider.${p}`),
                }))}
              />
              {has('accounting') && (
                <HotelAccount accountId={data.accountId} unbookedFils={data.unbookedFils} />
              )}
              {data.missing.length > 0 && (
                <p role="status" className="text-warn">
                  {t('hotel.missing', {
                    list: data.missing.map((m) => t(`hotel.needs.${m}`)).join(t('list_join')),
                  })}
                </p>
              )}
            </div>
          )}
        </QueryView>
      </Card>
      <Card
        title={t('hotel.packages')}
        actions={
          <Button size="sm" onClick={() => setEditing('new')}>
            {t('hotel.add_package')}
          </Button>
        }
      >
        <QueryView query={packages}>
          {(rows) =>
            rows.length === 0 ? (
              <p className="text-ink-soft">{t('hotel.no_packages')}</p>
            ) : (
              <ul className="grid gap-2">
                {rows.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-3">
                    <span>
                      <span dir="ltr" className="font-medium">
                        {p.code}
                      </span>{' '}
                      · {name(p)} · {t('hotel.per_person', { amount: format.money(p.perPersonFils) })}
                      {!p.active && <Badge>{t('off')}</Badge>}
                    </span>
                    <Button size="sm" variant="secondary" onClick={() => setEditing(p)}>
                      {t('edit')}
                    </Button>
                  </li>
                ))}
              </ul>
            )
          }
        </QueryView>
      </Card>
      {editing && <PackageForm start={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </>
  )
}

function PackageForm({ start, onClose }: { start: HotelPackage | null; onClose: () => void }) {
  const t = useT('segments')
  const toast = useToast()
  const errorText = useErrorText('segments')
  const [id] = useState(() => start?.id ?? newId())
  const [code, setCode] = useState(start?.code ?? '')
  const [name, setName] = useState(start?.name ?? '')
  const [nameAr, setNameAr] = useState(start?.nameAr ?? '')
  const [fils, setFils] = useState<Fils | null>(start?.perPersonFils ?? null)
  const [active, setActive] = useState(start?.active ?? true)
  const [excluded, setExcluded] = useState(start?.excludedItemIds ?? [])
  const [limit, setLimit] = useState<Fils | null>(start?.limitPerBillFils ?? null)
  const [child, setChild] = useState<Fils | null>(start?.childFils ?? null)
  const [from, setFrom] = useState(start?.fromTime ?? '')
  const [to, setTo] = useState(start?.toTime ?? '')
  const localName = useLocalName()
  const menu = useApi(catalogApi.sellableMenu, { query: { channel: 'counter' } })
  const save = useAction(hotelApi.savePackage, { refreshes: [hotelApi.packages], onDone: onClose })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    save.mutate(
      {
        params: { id },
        body: {
          code,
          name,
          nameAr,
          perPersonFils: fils ?? 0,
          active,
          excludedItemIds: excluded,
          limitPerBillFils: limit,
          childFils: child,
          fromTime: from,
          toTime: to,
        },
      },
      { onError: (e) => toast('error', errorText(e)) },
    )
  }
  return (
    <Dialog open onClose={onClose} title={t(start ? 'hotel.edit_package' : 'hotel.add_package')}>
      <form onSubmit={submit} className="grid gap-3">
        <TextField
          label={t('hotel.code')}
          hint={t('hotel.code_hint')}
          dir="ltr"
          value={code}
          required
          onChange={(e) => setCode(e.target.value)}
        />
        <TextField label={t('name_en')} value={name} required onChange={(e) => setName(e.target.value)} />
        <TextField
          label={t('name_ar')}
          dir="rtl"
          value={nameAr}
          onChange={(e) => setNameAr(e.target.value)}
        />
        <MoneyField label={t('hotel.allowance')} value={fils} onChange={setFils} />
        <MoneyField label={t('hotel.child_rate')} value={child} onChange={setChild} />
        <MoneyField label={t('hotel.bill_limit')} value={limit} onChange={setLimit} />
        <div className="grid grid-cols-2 gap-3">
          <TextField
            label={t('hotel.from_time')}
            type="time"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
          <TextField
            label={t('hotel.to_time')}
            type="time"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </div>
        <fieldset>
          <legend className="mb-1 text-sm font-medium">
            {t('hotel.excluded', { count: excluded.length })}
          </legend>
          <div className="grid max-h-48 overflow-y-auto sm:grid-cols-2">
            {(menu.data?.items ?? []).map((item) => (
              <CheckboxField
                key={item.id}
                label={localName(item)}
                checked={excluded.includes(item.id)}
                onChange={(on) =>
                  setExcluded((all) => (on ? [...all, item.id] : all.filter((x) => x !== item.id)))
                }
              />
            ))}
          </div>
        </fieldset>
        <CheckboxField label={t('in_use')} checked={active} onChange={setActive} />
        <Button type="submit" busy={save.isPending} disabled={!code.trim() || !name.trim() || !fils}>
          {t('common:save')}
        </Button>
      </form>
    </Dialog>
  )
}
