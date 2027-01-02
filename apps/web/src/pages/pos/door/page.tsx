import {
  type DoorBoard,
  type DoorReason,
  nightlifeApi,
  REFUSAL_REASONS_DOOR,
  ticketsApi,
} from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { Minus, Plus } from 'lucide-react'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { EntryForm } from '@/features/nightlife/entry-form.tsx'
import { NightHeader } from '@/features/nightlife/night-header.tsx'
import { useSettled } from '@/features/nightlife/use-settled.ts'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Button,
  CheckboxField,
  Dialog,
  EmptyState,
  IconButton,
  LinkButton,
  QueryView,
  ScreenBody,
  SelectField,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

const REFRESH = [nightlifeApi.doorBoard]
type Night = NonNullable<DoorBoard['event']>
type Entry = DoorBoard['entries'][number]
const ID_TYPES = ['emirates_id', 'passport', 'driving_licence', 'gcc_id'] as const

export default function DoorPage() {
  const t = useT('nightlife')
  const { can } = useSession()
  const board = useApi(nightlifeApi.doorBoard, { live: ['nightlife'] })
  return (
    <div className="flex h-full flex-col">
      <NightHeader title={t('door.title')} />
      <ScreenBody className="p-3 sm:p-4">
        <QueryView query={board}>
          {(data) =>
            data.event ? (
              <Door night={data.event} board={data} />
            ) : (
              <EmptyState
                title={t('no_night')}
                body={t('no_night_hint')}
                {...(can('nightlife.manage')
                  ? { action: <LinkButton to="/nights">{t('plan_night')}</LinkButton> }
                  : {})}
              />
            )
          }
        </QueryView>
      </ScreenBody>
    </div>
  )
}

function Door({ night, board }: { night: Night; board: DoorBoard }) {
  const t = useT('nightlife')
  const format = useFormat()
  const localName = useLocalName()
  const toast = useToast()
  const errorText = useErrorText('nightlife')
  const [people, setPeople] = useState(1)
  const [wristband, setWristband] = useState('')
  const [idSeen, setIdSeen] = useState('')
  const [charge, setCharge] = useState(true)
  const [search, setSearch] = useState('')
  const [refusing, setRefusing] = useState<{ entry?: Entry } | null>(null)
  const [adding, setAdding] = useState(false)

  const reset = () => {
    setPeople(1)
    setWristband('')
    setIdSeen('')
    setCharge(true)
  }
  const [settled, settle] = useSettled()
  const admit = useAction(nightlifeApi.admit, {
    refreshes: REFRESH,
    once: { id: 'admissionId' },
    perTap: true,
    onDone: (r) => {
      settle()
      toast('done', t('door.admitted', { inside: r.inside }))
      reset()
    },
  })
  const leave = useAction(nightlifeApi.exit, {
    refreshes: REFRESH,
    once: { id: 'exitId' },
    perTap: true,
    onDone: () => {
      settle()
      reset()
    },
  })

  const send = (entryId: string | undefined, reentry: boolean, count = people) =>
    admit.mutate(
      {
        params: { id: night.id },
        body: {
          admissionId: newId(),
          entryId,
          people: count,
          wristband: wristband.trim() || undefined,
          reentry,
          idDocument: ID_TYPES.find((d) => d === idSeen),
          charge,
        },
      },
      { onError: (e) => toast('error', errorText(e)) },
    )

  const needle = search.trim().toLowerCase()
  // A scanned ticket types its code into the search box.
  const code = /^t[0-9a-z_-]{10}$/.test(needle) ? needle : null
  const scanned = useApi(ticketsApi.find, {
    params: { id: night.id },
    query: { code: code ?? '' },
    enabled: code !== null,
  })
  const found = board.entries.filter(
    (e) =>
      !needle ||
      (code ? e.id === scanned.data?.entryId : e.name.toLowerCase().includes(needle)) ||
      (!code && (e.phone ?? '').includes(needle)),
  )
  const full = night.inside >= board.allowed

  return (
    <div className="mx-auto grid max-w-5xl gap-4 lg:grid-cols-2" inert={settled}>
      <section aria-label={t('door.inside')} className="grid content-start gap-3">
        <div className="rounded-card border border-line bg-surface p-4" role="status">
          <p className="font-medium">{localName(night)}</p>
          <p className="flex items-baseline gap-2">
            <span className="text-sm text-ink-soft">{t('door.inside')}</span>
            <span data-inside className="text-5xl font-semibold num">
              {night.inside}
            </span>
            <span className="text-ink-soft">{t('door.of', { capacity: board.allowed })}</span>
          </p>
          <p className={full ? 'font-medium text-danger' : 'text-ink-soft'}>
            {t('door.free', { count: Math.max(0, board.allowed - night.inside) })}
          </p>
          <p className="text-sm text-ink-soft">{t('door.refused', { count: board.refused })}</p>
          {board.coversOnBills > night.inside && (
            <p className="font-medium text-warn">{t('door.bills_show', { people: board.coversOnBills })}</p>
          )}
        </div>
        {board.noNationalDress && (
          <p className="rounded-control bg-warn-soft px-3 py-2 font-medium">{t('door.no_national_dress')}</p>
        )}
        {board.minAge !== null && (
          <p className="rounded-card border border-line bg-warn-soft p-3 font-medium text-warn">
            {t('door.age', { age: board.minAge })}
          </p>
        )}
        <div className="grid gap-3 rounded-card border border-line bg-surface p-4">
          <h2 className="font-semibold">{t('door.walk_in')}</h2>
          <div className="flex items-center gap-3">
            <span className="flex-1">{t('door.people')}</span>
            <IconButton size="lg" label="−" onClick={() => setPeople(Math.max(1, people - 1))}>
              <Minus className="size-6" aria-hidden />
            </IconButton>
            <output className="w-10 text-center text-2xl font-semibold num">{people}</output>
            <IconButton size="lg" label="+" onClick={() => setPeople(Math.min(50, people + 1))}>
              <Plus className="size-6" aria-hidden />
            </IconButton>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField
              label={t('door.wristband')}
              value={wristband}
              dir="ltr"
              onChange={(e) => setWristband(e.target.value)}
            />
            <SelectField
              label={t('door.id_seen')}
              value={idSeen}
              onChange={(e) => setIdSeen(e.target.value)}
              options={[
                { value: '', label: t('door.id.none') },
                ...ID_TYPES.map((d) => ({ value: d, label: t(`door.id.${d}`) })),
              ]}
            />
          </div>
          {night.coverFils > 0 && (
            <CheckboxField
              label={t('door.charge', { amount: format.money(night.coverFils) })}
              checked={charge}
              onChange={setCharge}
            />
          )}
          <div className="grid grid-cols-2 gap-2">
            <Button size="lg" busy={admit.isPending} onClick={() => send(undefined, false)}>
              {t('door.let_in')}
            </Button>
            <Button size="lg" variant="secondary" onClick={() => send(undefined, true)}>
              {t('door.came_back')}
            </Button>
            <Button
              size="lg"
              variant="secondary"
              onClick={() =>
                leave.mutate(
                  {
                    params: { id: night.id },
                    body: { exitId: newId(), people, wristband: wristband.trim() || undefined },
                  },
                  { onError: (e) => toast('error', errorText(e)) },
                )
              }
            >
              {t('door.went_out')}
            </Button>
            <Button size="lg" variant="danger" onClick={() => setRefusing({})}>
              {t('door.refuse')}
            </Button>
          </div>
        </div>
        {board.unpaid.length > 0 && (
          <div className="rounded-card border border-line bg-surface p-4">
            <h2 className="mb-2 font-semibold">{t('door.to_pay')}</h2>
            <ul className="grid gap-2">
              {board.unpaid.map((bill) => (
                <li key={bill.checkId} className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    {bill.name || localName(night)} ·{' '}
                    <span className="num">{format.money(bill.amountFils)}</span>
                  </span>
                  <LinkButton size="lg" to={`/pos/pay/${bill.checkId}`}>
                    {t('door.pay')}
                  </LinkButton>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <section aria-label={t('door.list')} className="grid content-start gap-3">
        <div className="flex flex-wrap items-end gap-2">
          <TextField
            className="min-w-48 flex-1"
            label={t('door.search')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Button size="lg" variant="secondary" onClick={() => setAdding(true)}>
            {t('door.add_guest')}
          </Button>
        </div>
        {found.length === 0 ? (
          <p className="text-ink-soft">{t('door.list_empty')}</p>
        ) : (
          <ul className="grid gap-2">
            {found.map((e) => {
              const places = 1 + e.plusOnes
              const left = places - e.arrived
              const unpaid = e.kind === 'ticket' && !e.paid
              return (
                <li key={e.id} data-entry={e.name} className="rounded-card border border-line bg-surface p-3">
                  <p className="font-semibold">{e.name}</p>
                  <p className="text-sm text-ink-soft">
                    {t('door.arrived', { arrived: e.arrived, places })}
                    {e.promoter ? ` · ${e.promoter}` : ''}
                    {e.kind === 'ticket' ? ` · ${t('door.ticket')}` : ''}
                    {e.paysCover ? ` · ${t('door.pays')}` : ''}
                  </p>
                  {e.note && <p className="text-sm">{e.note}</p>}
                  {e.late && e.kind === 'guest' && <p className="text-sm text-warn">{t('door.late')}</p>}
                  {unpaid && <p className="text-sm text-warn">{t('door.ticket_due')}</p>}
                  <div className="mt-2 flex flex-wrap gap-2">
                    {unpaid && e.checkId && (
                      <LinkButton size="lg" to={`/pos/pay/${e.checkId}`}>
                        {t('door.pay')}
                      </LinkButton>
                    )}
                    <Button
                      size="lg"
                      disabled={left <= 0 || unpaid}
                      onClick={() => send(e.id, false, Math.min(people, left) || 1)}
                    >
                      {t('door.let_in')}
                    </Button>
                    <Button size="lg" variant="secondary" onClick={() => setRefusing({ entry: e })}>
                      {t('door.refuse')}
                    </Button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {refusing && (
        <Refuse night={night} entry={refusing.entry} people={people} onClose={() => setRefusing(null)} />
      )}
      {adding && (
        <EntryForm
          event={night}
          onClose={() => {
            settle()
            setAdding(false)
          }}
        />
      )}
    </div>
  )
}

function Refuse({
  night,
  entry,
  people,
  onClose,
}: {
  night: Night
  entry: Entry | undefined
  people: number
  onClose: () => void
}) {
  const t = useT('nightlife')
  const errorText = useErrorText('nightlife')
  const toast = useToast()
  const refuse = useAction(nightlifeApi.refuse, { refreshes: REFRESH, once: true, onDone: onClose })
  const send = (reason: DoorReason) =>
    refuse.mutate(
      { params: { id: night.id }, body: { entryId: entry?.id, name: entry?.name, people, reason } },
      { onError: (e) => toast('error', errorText(e)) },
    )
  return (
    <Dialog open onClose={onClose} title={t('door.refuse')} description={t('door.reason')}>
      <div className="grid grid-cols-2 gap-2">
        {REFUSAL_REASONS_DOOR.map((reason) => (
          <Button key={reason} size="lg" variant="secondary" onClick={() => send(reason)}>
            {t(`door.reason.${reason}`)}
          </Button>
        ))}
      </div>
    </Dialog>
  )
}
