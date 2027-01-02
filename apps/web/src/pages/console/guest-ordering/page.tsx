import {
  type ConsumerNotice,
  catalogApi,
  floorApi,
  type GeoPoint,
  type GuestMode,
  type GuestSettings,
  type GuestTableCheck,
  guestOrderingApi,
  type ShopSettings,
  type ShopState,
  type ShopZone,
  webAddressApi,
} from '@mubinflow/contracts'
import { Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { renderSVG } from 'uqr'
import { useSession } from '@/entities/session'
import { CardWarning } from '@/features/ordering/card-warning.tsx'
import { FeeRefunds } from '@/features/ordering/fee-refunds.tsx'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import {
  Button,
  Card,
  IconButton,
  ImageUpload,
  MoneyField,
  PageHeader,
  QueryView,
  SelectField,
  TextArea,
  TextField,
  Toggle,
  useErrorText,
  useToast,
} from '@/shared/ui'
import { AreaShape } from './area-shape.tsx'
import { GuidePriceFields } from './guide-prices.tsx'

const MODES: GuestMode[] = ['look', 'order', 'pay', 'pay_only']
const CHECKS: GuestTableCheck[] = ['none', 'first_order', 'staff_opens', 'daily_code']

export default function GuestOrderingPage() {
  const t = useT('ordering')
  const settings = useApi(guestOrderingApi.getSettings)
  const shop = useApi(guestOrderingApi.getShop)
  const notice = useApi(guestOrderingApi.getConsumerNotice)
  return (
    <>
      <PageHeader title={t('guests.title')} intro={t('guests.intro')} />
      <CardWarning />
      <div className="grid gap-6">
        <QueryView query={settings}>{(data) => <Tables current={data} />}</QueryView>
        <QueryView query={shop}>{(data) => <Shop current={data} />}</QueryView>
        <QueryView query={notice}>{(data) => <Notice current={data} />}</QueryView>
        <FeeRefunds />
        <OwnAddress />
        <Card title={t('guests.kiosk')}>
          <p>{t('guests.kiosk_how')}</p>
          <p className="mt-2 font-medium num" dir="ltr">
            {location.origin}/kiosk
          </p>
        </Card>
      </div>
    </>
  )
}

/** The minimum charge, terms and return rules, in the owner's own words. */
function Notice({ current }: { current: ConsumerNotice }) {
  const t = useT('ordering')
  const toast = useToast()
  const errorText = useErrorText('ordering')
  const [form, setForm] = useState(current)
  const save = useAction(guestOrderingApi.saveConsumerNotice, {
    refreshes: [guestOrderingApi.getConsumerNotice],
    onDone: () => toast('done', t('common:saved')),
  })
  const localName = useLocalName()
  const items = useApi(catalogApi.listItems)
  const words = (key: 'termsEn' | 'termsAr' | 'returnsEn' | 'returnsAr', label: string) => (
    <TextArea
      label={label}
      dir={key.endsWith('Ar') ? 'rtl' : 'ltr'}
      rows={5}
      value={form[key]}
      onChange={(e) => setForm({ ...form, [key]: e.target.value })}
    />
  )
  return (
    <Card title={t('notice.title')}>
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          save.mutate({ body: form })
        }}
      >
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
        <MoneyField
          label={t('notice.minimum')}
          hint={t('notice.minimum_hint')}
          value={form.minimumChargeFils}
          onChange={(minimumChargeFils) => setForm({ ...form, minimumChargeFils })}
        />
        <SelectField
          label={t('notice.bag')}
          hint={t('notice.bag_hint')}
          value={form.bagItemId ?? ''}
          onChange={(e) => setForm({ ...form, bagItemId: e.target.value || null })}
          options={[
            { value: '', label: t('notice.no_bag') },
            ...(items.data ?? []).map((i) => ({ value: i.id, label: localName(i) })),
          ]}
        />
        <p className="text-sm text-ink-soft">{t('notice.terms_hint')}</p>
        <div className="grid gap-4 sm:grid-cols-2">
          {words('termsEn', t('notice.terms_en'))}
          {words('termsAr', t('notice.terms_ar'))}
          {words('returnsEn', t('notice.returns_en'))}
          {words('returnsAr', t('notice.returns_ar'))}
        </div>
        <div>
          <Button type="submit" busy={save.isPending}>
            {t('notice.save')}
          </Button>
        </div>
      </form>
    </Card>
  )
}

function Tables({ current }: { current: GuestSettings & { todayCode: string } }) {
  const t = useT('ordering')
  const localName = useLocalName()
  const toast = useToast()
  const errorText = useErrorText('ordering')
  const tables = useApi(floorApi.listTables)
  const { todayCode, ...saved } = current
  const [form, setForm] = useState<GuestSettings>(saved)
  const save = useAction(guestOrderingApi.saveSettings, {
    refreshes: [guestOrderingApi.getSettings],
    onDone: () => toast('done', t('common:saved')),
  })
  const areas = [...new Map((tables.data ?? []).map((table) => [table.areaId, table])).values()]
  const modes = MODES.map((value) => ({ value, label: t(`guests.mode.${value}`) }))
  return (
    <Card title={t('guests.tables')}>
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          save.mutate({ body: form })
        }}
      >
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            label={t('guests.default_mode')}
            options={modes}
            value={form.defaultMode}
            onChange={(e) => setForm({ ...form, defaultMode: e.target.value as GuestMode })}
          />
          {areas.map((area) => (
            <SelectField
              key={area.areaId}
              label={localName({ name: area.areaName, nameAr: area.areaNameAr })}
              options={[{ value: '', label: t('guests.as_usual') }, ...modes]}
              value={form.areaModes[area.areaId] ?? ''}
              onChange={(e) => {
                const areaModes = { ...form.areaModes }
                if (e.target.value) areaModes[area.areaId] = e.target.value as GuestMode
                else delete areaModes[area.areaId]
                setForm({ ...form, areaModes })
              }}
            />
          ))}
        </div>
        <SelectField
          label={t('guests.check')}
          hint={t(`guests.check_hint.${form.tableCheck}`)}
          options={CHECKS.map((value) => ({ value, label: t(`guests.check_option.${value}`) }))}
          value={form.tableCheck}
          onChange={(e) => setForm({ ...form, tableCheck: e.target.value as GuestTableCheck })}
        />
        {form.tableCheck === 'daily_code' && (
          <p className="rounded-control bg-brand-soft p-3">
            {t('guests.today_code')} <strong className="text-2xl num">{todayCode}</strong>
          </p>
        )}
        <Toggle
          label={t('guests.call_waiter')}
          checked={form.callWaiter}
          onChange={(callWaiter) => setForm({ ...form, callWaiter })}
        />
        <Toggle
          label={t('guests.call_manager')}
          checked={form.callManager}
          onChange={(callManager) => setForm({ ...form, callManager })}
        />
        <Toggle
          label={t('guests.kiosk_pay_first')}
          checked={form.kioskPayFirst}
          onChange={(kioskPayFirst) => setForm({ ...form, kioskPayFirst })}
        />
        <GuidePriceFields
          value={form.guidePrices}
          onChange={(guidePrices) => setForm({ ...form, guidePrices })}
        />
        <TextField
          label={t('guests.venue_url')}
          hint={t('guests.venue_url_hint')}
          type="url"
          dir="ltr"
          value={form.venueUrl ?? ''}
          onChange={(e) => setForm({ ...form, venueUrl: e.target.value.trim() || null })}
        />
        <TextField
          label={t('guests.review_url')}
          hint={t('guests.review_url_hint')}
          type="url"
          dir="ltr"
          value={form.reviewUrl ?? ''}
          onChange={(e) => setForm({ ...form, reviewUrl: e.target.value.trim() || null })}
        />
        {form.reviewUrl && (
          <>
            <Toggle
              label={t('guests.review_happy')}
              checked={form.reviewFor === 'happy'}
              onChange={(happy) => setForm({ ...form, reviewFor: happy ? 'happy' : 'everyone' })}
            />
            {form.reviewFor === 'happy' && (
              <p className="text-sm text-warn">{t('guests.review_happy_hint')}</p>
            )}
          </>
        )}
        <div>
          <Button type="submit" busy={save.isPending}>
            {t('common:save')}
          </Button>
        </div>
      </form>
    </Card>
  )
}

function Shop({ current }: { current: ShopState }) {
  const t = useT('ordering')
  const toast = useToast()
  const errorText = useErrorText('ordering')
  const { paused, busy, url, ...saved } = current
  const [form, setForm] = useState<ShopSettings>(saved)
  const set = (change: Partial<ShopSettings>) => setForm({ ...form, ...change })
  const save = useAction(guestOrderingApi.saveShop, {
    refreshes: [guestOrderingApi.getShop],
    onDone: () => toast('done', t('common:saved')),
  })
  const pause = useAction(guestOrderingApi.pauseShop, { refreshes: [guestOrderingApi.getShop] })
  const slow = useAction(guestOrderingApi.slowShop, { refreshes: [guestOrderingApi.getShop] })
  const zone = (index: number, change: Partial<ShopZone>) =>
    set({ zones: form.zones.map((z, i) => (i === index ? { ...z, ...change } : z)) })
  const number = (value: string) => Number(value.replace(/\D/g, '').slice(0, 3))
  return (
    <Card
      title={t('guests.shop')}
      actions={
        current.enabled && (
          <div className="flex flex-wrap gap-2">
            {!paused && (
              <Button
                variant="secondary"
                busy={slow.isPending}
                onClick={() => slow.mutate({ body: { busy: !busy } })}
              >
                {t(busy ? 'guests.normal' : 'guests.slow')}
              </Button>
            )}
            <Button
              variant="secondary"
              busy={pause.isPending}
              onClick={() => pause.mutate({ body: { paused: !paused } })}
            >
              {t(paused ? 'guests.resume' : 'guests.pause')}
            </Button>
          </div>
        )
      }
    >
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          save.mutate({ body: { ...form, zones: form.zones.filter((z) => z.name.trim()) } })
        }}
      >
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
        {current.enabled && (
          <div className="flex flex-wrap items-center gap-4 rounded-control bg-sunken p-3">
            <img
              className="size-28 bg-white p-1"
              src={`data:image/svg+xml;utf8,${encodeURIComponent(renderSVG(url))}`}
              alt={t('guests.shop_code')}
            />
            <div>
              <p className="font-medium">
                {t(paused ? 'guests.shop_paused' : busy ? 'guests.shop_busy' : 'guests.shop_open')}
              </p>
              <a className="text-brand underline" href={url} target="_blank" rel="noreferrer" dir="ltr">
                {url}
              </a>
            </div>
          </div>
        )}
        {current.enabled && <BrandPages url={url} />}
        <Toggle label={t('guests.shop_on')} checked={form.enabled} onChange={(enabled) => set({ enabled })} />
        {form.enabled && (
          <>
            <ImageUpload
              label={t('guests.cover')}
              value={form.coverFileId}
              onChange={(coverFileId) => set({ coverFileId })}
            />
            <Toggle label={t('guests.pickup')} checked={form.pickup} onChange={(pickup) => set({ pickup })} />
            {form.pickup && (
              <>
                <Toggle
                  label={t('guests.rounds')}
                  checked={form.rounds}
                  onChange={(rounds) => set({ rounds })}
                />
                {form.rounds && current.rounds && (
                  <a
                    className="text-brand underline"
                    href={url.replace('/order/', '/round/')}
                    target="_blank"
                    rel="noreferrer"
                    dir="ltr"
                  >
                    {url.replace('/order/', '/round/')}
                  </a>
                )}
              </>
            )}
            <Toggle
              label={t('guests.delivery')}
              checked={form.delivery}
              onChange={(delivery) => set({ delivery })}
            />
            {form.delivery && (
              <fieldset className="grid gap-3">
                <legend className="mb-2 font-medium">{t('guests.zones')}</legend>
                <BranchPlace value={form.location} onChange={(location) => set({ location })} />
                {form.zones.map((z, i) => (
                  <div
                    // biome-ignore lint/suspicious/noArrayIndexKey: rows have no identity of their own
                    key={i}
                    className="grid gap-2 border-b border-line pb-3 sm:grid-cols-[1fr_1fr_8rem_8rem_auto] sm:items-end"
                  >
                    <TextField
                      label={t('guests.zone_name')}
                      value={z.name}
                      onChange={(e) => zone(i, { name: e.target.value })}
                    />
                    <TextField
                      label={t('guests.zone_name_ar')}
                      dir="rtl"
                      value={z.nameAr ?? ''}
                      onChange={(e) => zone(i, { nameAr: e.target.value || null })}
                    />
                    <MoneyField
                      label={t('guests.zone_fee')}
                      value={z.feeFils}
                      onChange={(v) => zone(i, { feeFils: v ?? 0 })}
                    />
                    <MoneyField
                      label={t('guests.zone_min')}
                      value={z.minOrderFils}
                      onChange={(v) => zone(i, { minOrderFils: v ?? 0 })}
                    />
                    <TextField
                      label={t('guests.zone_extra')}
                      inputMode="numeric"
                      dir="ltr"
                      value={z.extraMinutes || ''}
                      onChange={(e) =>
                        zone(i, { extraMinutes: Math.min(240, Number(e.target.value.replace(/\D/g, ''))) })
                      }
                    />
                    <IconButton
                      label={t('guests.zone_remove')}
                      onClick={() => set({ zones: form.zones.filter((_, j) => j !== i) })}
                    >
                      <Trash2 className="size-4" aria-hidden />
                    </IconButton>
                    <div className="sm:col-span-5">
                      <AreaShape zone={z} centre={form.location} onChange={(change) => zone(i, change)} />
                    </div>
                  </div>
                ))}
                <div>
                  <Button
                    variant="secondary"
                    icon={<Plus className="size-4" aria-hidden />}
                    onClick={() =>
                      set({
                        zones: [
                          ...form.zones,
                          {
                            name: '',
                            nameAr: null,
                            feeFils: 0,
                            minOrderFils: 0,
                            extraMinutes: 0,
                            radiusKm: null,
                            outline: null,
                          },
                        ],
                      })
                    }
                  >
                    {t('guests.zone_add')}
                  </Button>
                </div>
              </fieldset>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                label={t('guests.lead')}
                inputMode="numeric"
                dir="ltr"
                value={String(form.leadMinutes || '')}
                onChange={(e) => set({ leadMinutes: number(e.target.value) })}
              />
              <MoneyField
                label={t('guests.max_order')}
                hint={t('guests.max_order_hint')}
                value={form.maxOrderFils}
                onChange={(v) => set({ maxOrderFils: v ?? 0 })}
              />
              <TextField
                label={t('guests.open_from')}
                hint={t('guests.hours_hint')}
                type="time"
                value={form.openFrom ?? ''}
                onChange={(e) => set({ openFrom: e.target.value || null })}
              />
              <TextField
                label={t('guests.open_to')}
                type="time"
                value={form.openTo ?? ''}
                onChange={(e) => set({ openTo: e.target.value || null })}
              />
            </div>
            {form.pickup && (
              <Toggle
                label={t('guests.pay_first_pickup')}
                hint={t('guests.pay_first_hint', { count: 20 })}
                checked={form.payFirstPickup}
                onChange={(payFirstPickup) => set({ payFirstPickup })}
              />
            )}
            {form.delivery && (
              <Toggle
                label={t('guests.pay_first_delivery')}
                hint={t('guests.pay_first_hint', { count: 20 })}
                checked={form.payFirstDelivery}
                onChange={(payFirstDelivery) => set({ payFirstDelivery })}
              />
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                label={t('guests.busy_extra')}
                hint={t('guests.busy_hint')}
                inputMode="numeric"
                dir="ltr"
                value={String(form.busyExtraMinutes)}
                onChange={(e) => set({ busyExtraMinutes: number(e.target.value) })}
              />
              <TextField
                label={t('guests.busy_per_quarter')}
                inputMode="numeric"
                dir="ltr"
                value={String(form.busyPerQuarter || '')}
                onChange={(e) => set({ busyPerQuarter: number(e.target.value) })}
              />
            </div>
            <Toggle
              label={t('guests.accept_first')}
              checked={form.acceptFirst}
              onChange={(acceptFirst) => set({ acceptFirst })}
            />
            {!form.acceptFirst && (
              <TextField
                label={t('guests.unproven_per_hour')}
                hint={t('guests.unproven_per_hour_hint')}
                type="number"
                inputMode="numeric"
                min={1}
                max={500}
                dir="ltr"
                value={String(form.unprovenPerHour)}
                onChange={(e) =>
                  set({ unprovenPerHour: Math.min(500, Math.max(1, Number(e.target.value) || 1)) })
                }
              />
            )}
            <Toggle
              label={t('guests.pay_online')}
              hint={t('guests.pay_online_hint')}
              checked={form.onlinePayment}
              onChange={(onlinePayment) => set({ onlinePayment })}
            />
          </>
        )}
        <div>
          <Button type="submit" busy={save.isPending}>
            {t('common:save')}
          </Button>
        </div>
      </form>
    </Card>
  )
}

/** Where distances are measured from. Typed, or read from a device standing in the branch. */
function BranchPlace({
  value,
  onChange,
}: {
  value: GeoPoint | null
  onChange: (at: GeoPoint | null) => void
}) {
  const t = useT('ordering')
  const [typed, setTyped] = useState({ lat: String(value?.lat ?? ''), lng: String(value?.lng ?? '') })
  const set = (next: typeof typed) => {
    setTyped(next)
    const [lat, lng] = [Number(next.lat), Number(next.lng)]
    const good = next.lat !== '' && next.lng !== '' && Math.abs(lat) <= 90 && Math.abs(lng) <= 180
    onChange(good ? { lat, lng } : null)
  }
  return (
    <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
      <TextField
        label={`${t('guests.branch_at')}: ${t('guests.lat')}`}
        inputMode="decimal"
        dir="ltr"
        value={typed.lat}
        onChange={(e) => set({ ...typed, lat: e.target.value })}
      />
      <TextField
        label={`${t('guests.branch_at')}: ${t('guests.lng')}`}
        inputMode="decimal"
        dir="ltr"
        value={typed.lng}
        onChange={(e) => set({ ...typed, lng: e.target.value })}
      />
      <Button
        variant="secondary"
        onClick={() =>
          navigator.geolocation.getCurrentPosition((at) =>
            set({ lat: at.coords.latitude.toFixed(6), lng: at.coords.longitude.toFixed(6) }),
          )
        }
      >
        {t('guests.here')}
      </Button>
      <p className="text-sm text-ink-soft sm:col-span-3">{t('guests.here_hint')}</p>
    </div>
  )
}

/** Their own name for the shop and the booking page. Set in the cloud, which is where guests arrive. */
function OwnAddress() {
  const t = useT('ordering')
  const errorText = useErrorText('ordering')
  const current = useApi(webAddressApi.get)
  const [typed, setTyped] = useState<string | null>(null)
  const refreshes = [webAddressApi.get]
  const save = useAction(webAddressApi.save, { refreshes, onDone: () => setTyped(null) })
  const check = useAction(webAddressApi.check, { refreshes })
  const data = check.data ?? current.data
  if (!data) return null
  const error = save.error ?? check.error
  const found = check.data?.found
  return (
    <Card title={t('web.title')}>
      <div className="grid gap-3">
        <p className="text-ink-soft">{t('web.intro')}</p>
        {error && (
          <p role="alert" className="text-danger">
            {errorText(error)}
          </p>
        )}
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            check.reset()
            save.mutate({ body: { host: typed?.trim() || null } })
          }}
        >
          <TextField
            label={t('web.host')}
            dir="ltr"
            value={typed ?? data.host ?? ''}
            onChange={(e) => setTyped(e.target.value)}
          />
          <Button type="submit" busy={save.isPending} disabled={typed === null}>
            {t('web.save')}
          </Button>
          {data.host && (
            <Button
              variant="secondary"
              onClick={() => {
                check.reset()
                save.mutate({ body: { host: null } })
              }}
            >
              {t('web.remove')}
            </Button>
          )}
        </form>
        {data.host && data.proof && (
          <>
            <p className="font-medium">{t('web.records')}</p>
            <ul className="grid gap-1 break-all rounded-control bg-sunken p-3 text-sm">
              <li>{t('web.cname', { host: data.host, target: data.target })}</li>
              <li>{t('web.txt', { name: data.proof.name, value: data.proof.value })}</li>
            </ul>
            <div>
              <Button variant="secondary" busy={check.isPending} onClick={() => check.mutate({})}>
                {t('web.check')}
              </Button>
            </div>
            <p role="status" className="font-medium">
              {data.verified ? t('web.works', { host: data.host }) : t('web.wait')}
            </p>
            {found && (
              <ul className="text-sm">
                <li>{t(found.owned ? 'web.owned_yes' : 'web.owned_no')}</li>
                <li>{t(found.pointsHere ? 'web.points_yes' : 'web.points_no')}</li>
                {data.verified && <li>{t(found.secure ? 'web.secure_yes' : 'web.secure_no')}</li>}
              </ul>
            )}
          </>
        )}
      </div>
    </Card>
  )
}

/** A kitchen that runs several brands gives each its own page and code. */
function BrandPages({ url }: { url: string }) {
  const t = useT('ordering')
  const localName = useLocalName()
  const { me } = useSession()
  if (me.brands.length < 2) return null
  return (
    <ul className="grid gap-3" aria-label={t('guests.brand_pages')}>
      {me.brands.map((brand) => {
        const own = `${url}${url.includes('?') ? '&' : '?'}brand=${brand.id}`
        return (
          <li key={brand.id} className="flex flex-wrap items-center gap-4 rounded-control bg-sunken p-3">
            <img
              className="size-28 bg-white p-1"
              src={`data:image/svg+xml;utf8,${encodeURIComponent(renderSVG(own))}`}
              alt={t('guests.brand_code', { brand: localName(brand) })}
            />
            <div>
              <p className="font-medium">{localName(brand)}</p>
              <a className="text-brand underline" href={own} target="_blank" rel="noreferrer" dir="ltr">
                {own}
              </a>
            </div>
          </li>
        )
      })}
    </ul>
  )
}
