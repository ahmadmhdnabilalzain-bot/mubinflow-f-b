import { catalogApi, type OrderingSettings, orderingApi, type Reason } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { IftarCard } from '@/features/ordering/iftar-settings.tsx'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import {
  Button,
  Card,
  Dialog,
  PageHeader,
  QueryView,
  SelectField,
  TextField,
  Toggle,
  useErrorText,
  useToast,
} from '@/shared/ui'

export default function OrderRulesPage() {
  const t = useT('ordering')
  const settings = useApi(orderingApi.settings)
  const reasons = useApi(orderingApi.reasons)
  const [editing, setEditing] = useState<Reason | 'cancel' | 'discount' | null>(null)
  const localName = useLocalName()
  return (
    <>
      <PageHeader title={t('rules.title')} intro={t('rules.intro')} />
      <div className="grid gap-6">
        <QueryView query={settings}>{(data) => <Limits current={data} />}</QueryView>
        <QueryView query={settings}>{(data) => <ChildrenCard current={data} />}</QueryView>
        <IftarCard />
        <QueryView query={reasons}>
          {(list) => (
            <div className="grid gap-6 md:grid-cols-2">
              {(['cancel', 'discount'] as const).map((kind) => (
                <Card key={kind}>
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <h2 className="font-semibold">{t(`rules.${kind}_reasons`)}</h2>
                    <Button
                      variant="secondary"
                      size="sm"
                      icon={<Plus className="size-4" aria-hidden />}
                      onClick={() => setEditing(kind)}
                    >
                      {t('rules.add_reason')}
                    </Button>
                  </div>
                  <ul className="divide-y divide-line">
                    {list
                      .filter((r) => r.kind === kind)
                      .map((reason) => (
                        <li key={reason.id}>
                          <button
                            type="button"
                            className="min-h-11 w-full text-start hover:underline"
                            onClick={() => setEditing(reason)}
                          >
                            {localName(reason)}
                          </button>
                        </li>
                      ))}
                  </ul>
                </Card>
              ))}
            </div>
          )}
        </QueryView>
      </div>
      {editing && <ReasonDialog reason={editing} onClose={() => setEditing(null)} />}
    </>
  )
}

function Limits({ current }: { current: OrderingSettings }) {
  const t = useT('ordering')
  const toast = useToast()
  const errorText = useErrorText('ordering')
  const save = useAction(orderingApi.saveSettings, {
    refreshes: [orderingApi.settings],
    onDone: () => toast('done', t('common:saved')),
  })
  const [form, setForm] = useState({
    staff: String(current.staffDiscountBp / 100),
    manager: String(current.managerDiscountBp / 100),
    late: String(current.lateAfterMinutes),
    table: String(current.tableMinutes),
    lead: String(current.releaseLeadMinutes),
    serveWait: String(current.serveWaitMinutes),
    billWait: String(current.billWaitMinutes),
    orderWait: String(current.orderWaitMinutes),
    busy: String(current.busyTickets),
    lock: String(current.lockAfterMinutes),
    favourites: current.favouriteItemIds,
    thisHour: current.popularThisHour,
    accept: current.acceptGuestOrders,
    curbside: current.curbside,
    driveThru: current.driveThru,
    recipeCards: current.recipeCards,
    cookTogether: current.cookTogether,
    packCheck: current.packCheck,
    packExtras: current.packExtras,
  })
  const number = (
    key:
      | 'staff'
      | 'manager'
      | 'late'
      | 'table'
      | 'lead'
      | 'serveWait'
      | 'billWait'
      | 'orderWait'
      | 'busy'
      | 'lock',
    label: string,
    hint: string,
  ) => (
    <TextField
      label={label}
      hint={hint}
      inputMode="numeric"
      dir="ltr"
      value={form[key]}
      onChange={(e) => setForm({ ...form, [key]: e.target.value.replace(/\D/g, '').slice(0, 4) })}
    />
  )
  return (
    <Card>
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          save.mutate({
            body: {
              staffDiscountBp: Number(form.staff) * 100,
              managerDiscountBp: Number(form.manager) * 100,
              lateAfterMinutes: Number(form.late),
              tableMinutes: Number(form.table),
              releaseLeadMinutes: Number(form.lead),
              serveWaitMinutes: Number(form.serveWait),
              billWaitMinutes: Number(form.billWait),
              orderWaitMinutes: Number(form.orderWait),
              busyTickets: Number(form.busy),
              lockAfterMinutes: Number(form.lock),
              favouriteItemIds: form.favourites,
              popularThisHour: form.thisHour,
              acceptGuestOrders: form.accept,
              curbside: form.curbside,
              driveThru: form.driveThru,
              recipeCards: form.recipeCards,
              cookTogether: form.cookTogether,
              packCheck: form.packCheck,
              packExtras: form.packExtras.filter((e) => e.name.trim()),
            },
          })
        }}
      >
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          {number('staff', t('rules.staff_limit'), t('rules.staff_limit_hint'))}
          {number('manager', t('rules.manager_limit'), t('rules.manager_limit_hint'))}
          {number('late', t('rules.late'), t('rules.late_hint'))}
          {number('table', t('rules.table_time'), t('rules.table_time_hint'))}
          {number('lead', t('rules.lead'), t('rules.lead_hint'))}
          {number('serveWait', t('rules.serve_wait'), t('rules.serve_wait_hint'))}
          {number('billWait', t('rules.bill_wait'), t('rules.bill_wait_hint'))}
          {number('orderWait', t('rules.order_wait'), t('rules.order_wait_hint'))}
          {number('busy', t('rules.busy_tickets'), t('rules.busy_tickets_hint'))}
          {number('lock', t('rules.lock_after'), t('rules.lock_after_hint'))}
        </div>
        <Favourites chosen={form.favourites} onChange={(favourites) => setForm({ ...form, favourites })} />
        <Toggle
          label={t('rules.this_hour')}
          checked={form.thisHour}
          onChange={(thisHour) => setForm({ ...form, thisHour })}
        />
        <Toggle
          label={t('rules.accept_guest')}
          checked={form.accept}
          onChange={(accept) => setForm({ ...form, accept })}
        />
        <Toggle
          label={t('rules.recipe_cards')}
          checked={form.recipeCards}
          onChange={(recipeCards) => setForm({ ...form, recipeCards })}
        />
        <Toggle
          label={t('rules.cook_together')}
          checked={form.cookTogether}
          onChange={(cookTogether) => setForm({ ...form, cookTogether })}
        />
        <Toggle
          label={t('rules.pack_check')}
          checked={form.packCheck}
          onChange={(packCheck) => setForm({ ...form, packCheck })}
        />
        {form.packCheck && (
          <fieldset className="grid gap-3">
            <legend className="mb-2 font-semibold">{t('rules.pack_extras')}</legend>
            {form.packExtras.map((extra, i) => {
              const change = (more: Partial<typeof extra>) =>
                setForm({
                  ...form,
                  packExtras: form.packExtras.map((e, j) => (j === i ? { ...e, ...more } : e)),
                })
              return (
                // biome-ignore lint/suspicious/noArrayIndexKey: rows are only added and removed at the end
                <div key={i} className="grid gap-3 sm:grid-cols-2">
                  <TextField
                    label={t('stations.name')}
                    value={extra.name}
                    onChange={(e) => change({ name: e.target.value })}
                  />
                  <TextField
                    label={t('stations.name_ar')}
                    dir="rtl"
                    value={extra.nameAr ?? ''}
                    onChange={(e) => change({ nameAr: e.target.value || null })}
                  />
                </div>
              )
            })}
            <div className="flex gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={form.packExtras.length >= 12}
                onClick={() =>
                  setForm({ ...form, packExtras: [...form.packExtras, { name: '', nameAr: null }] })
                }
              >
                {t('rules.pack_add')}
              </Button>
              <Button
                variant="quiet"
                size="sm"
                disabled={form.packExtras.length === 0}
                onClick={() => setForm({ ...form, packExtras: form.packExtras.slice(0, -1) })}
              >
                {t('rules.pack_remove')}
              </Button>
            </div>
          </fieldset>
        )}
        <Toggle
          label={t('rules.curbside')}
          checked={form.curbside}
          onChange={(curbside) => setForm({ ...form, curbside })}
        />
        <Toggle
          label={t('rules.drive_thru')}
          checked={form.driveThru}
          onChange={(driveThru) => setForm({ ...form, driveThru })}
        />
        <div>
          <Button type="submit" busy={save.isPending}>
            {t('common:save')}
          </Button>
        </div>
      </form>
    </Card>
  )
}

/** Dishes the order screen shows first. */
function Favourites({ chosen, onChange }: { chosen: string[]; onChange: (ids: string[]) => void }) {
  const t = useT('ordering')
  const localName = useLocalName()
  const menu = useApi(catalogApi.sellableMenu, { query: { channel: 'waiter' } })
  const items = new Map((menu.data?.items ?? []).map((i) => [i.id, i]))
  if (items.size === 0) return null
  return (
    <div className="grid gap-2">
      <SelectField
        label={t('rules.favourites')}
        hint={t('rules.favourites_hint')}
        value=""
        onChange={(e) => e.target.value && onChange([...chosen, e.target.value].slice(0, 24))}
        options={[
          { value: '', label: '' },
          ...[...items.values()]
            .filter((i) => !chosen.includes(i.id))
            .map((i) => ({ value: i.id, label: localName(i) })),
        ]}
      />
      <div className="flex flex-wrap gap-2">
        {chosen.map((id) => {
          const item = items.get(id)
          return item ? (
            <Button key={id} variant="secondary" onClick={() => onChange(chosen.filter((x) => x !== id))}>
              {localName(item)} ×
            </Button>
          ) : null
        })}
      </div>
    </div>
  )
}

function ReasonDialog({ reason, onClose }: { reason: Reason | 'cancel' | 'discount'; onClose: () => void }) {
  const t = useT('ordering')
  const existing = typeof reason === 'string' ? null : reason
  const [id] = useState(() => existing?.id ?? newId())
  const [name, setName] = useState(existing?.name ?? '')
  const [nameAr, setNameAr] = useState(existing?.nameAr ?? '')
  const save = useAction(orderingApi.saveReason, { refreshes: [orderingApi.reasons], onDone: onClose })
  const submit = (archived: boolean) =>
    save.mutate({
      params: { id },
      body: {
        kind: typeof reason === 'string' ? reason : reason.kind,
        name,
        nameAr: nameAr || null,
        archived,
      },
    })
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title={existing ? t('rules.edit_reason') : t('rules.add_reason')}
      footer={
        <>
          {existing && (
            <Button variant="secondary" className="me-auto" onClick={() => submit(true)}>
              {t('rules.remove_reason')}
            </Button>
          )}
          <Button busy={save.isPending} disabled={!name.trim()} onClick={() => submit(false)}>
            {t('common:save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <TextField label={t('stations.name')} value={name} onChange={(e) => setName(e.target.value)} />
        <TextField
          label={t('stations.name_ar')}
          dir="rtl"
          value={nameAr}
          onChange={(e) => setNameAr(e.target.value)}
        />
      </div>
    </Dialog>
  )
}

function ChildrenCard({ current }: { current: OrderingSettings }) {
  const t = useT('ordering')
  const toast = useToast()
  const errorText = useErrorText('ordering')
  const [on, setOn] = useState(current.childrenFirst)
  const [wait, setWait] = useState(String(current.childrenHeadStartMinutes))
  const save = useAction(orderingApi.saveSettings, {
    refreshes: [orderingApi.settings],
    onDone: () => toast('done', t('common:saved')),
  })
  return (
    <Card title={t('rules.children_title')}>
      <div className="grid gap-4">
        <p className="text-ink-soft">{t('rules.children_intro')}</p>
        <Toggle label={t('rules.children_first')} checked={on} onChange={setOn} />
        <TextField
          label={t('rules.children_wait')}
          type="number"
          min={0}
          max={20}
          value={wait}
          onChange={(e) => setWait(e.target.value)}
        />
        <div>
          <Button
            busy={save.isPending}
            onClick={() =>
              save.mutate(
                { body: { ...current, childrenFirst: on, childrenHeadStartMinutes: Number(wait) || 0 } },
                { onError: (e) => toast('error', errorText(e)) },
              )
            }
          >
            {t('rules.children_save')}
          </Button>
        </div>
      </div>
    </Card>
  )
}
