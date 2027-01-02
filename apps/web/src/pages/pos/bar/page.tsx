import {
  catalogApi,
  floorApi,
  nightlifeApi,
  type OrderLine,
  orderingApi,
  type Tab,
  type TerminalTask,
} from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { Moon, Sun } from 'lucide-react'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { BottleRuns } from '@/features/nightlife/bottle-runs.tsx'
import { LastCall } from '@/features/nightlife/last-call.tsx'
import { NightHeader } from '@/features/nightlife/night-header.tsx'
import { BottlePackages, KeepBottles } from '@/features/nightlife/packages.tsx'
import { ReasonDialog } from '@/features/nightlife/reason-dialog.tsx'
import { PendingTerminalTasks, TerminalTasks } from '@/features/nightlife/terminal-tasks.tsx'
import { useSettled } from '@/features/nightlife/use-settled.ts'
import { WristbandButton } from '@/features/nightlife/wristband-button.tsx'
import { useIdQuestion } from '@/features/ordering/id-question.tsx'
import { ApiError, useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { cx } from '@/shared/lib/cx'
import {
  Button,
  ConfirmDialog,
  Dialog,
  EmptyState,
  IconButton,
  LinkButton,
  MoneyField,
  QueryView,
  ScreenBody,
  SelectField,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

const REFRESH = [nightlifeApi.tabs, orderingApi.order, nightlifeApi.compLeft]
const THEME_KEY = 'mf.bar.theme'

export default function BarPage() {
  const t = useT('nightlife')
  const [night, setNight] = useState(() => localStorage.getItem(THEME_KEY) !== 'day')
  const flip = () => {
    localStorage.setItem(THEME_KEY, night ? 'day' : 'night')
    setNight(!night)
  }
  const tabs = useApi(nightlifeApi.tabs, { live: ['nightlife', 'ordering'] })
  const [chosen, setChosen] = useState<string | null>(null)
  const [opening, setOpening] = useState(false)
  const [settled, settle] = useSettled()
  return (
    <div data-theme={night ? 'night' : 'day'} className="flex h-full flex-col bg-canvas">
      <NightHeader title={t('bar.title')}>
        <IconButton size="lg" label={night ? t('bar.light') : t('bar.dark')} onClick={flip}>
          {night ? <Sun className="size-5" aria-hidden /> : <Moon className="size-5" aria-hidden />}
        </IconButton>
      </NightHeader>
      <ScreenBody className="p-3 sm:p-4">
        <LastCall />
        <PendingTerminalTasks />
        <BottleRuns />
        <QueryView query={tabs}>
          {(all) => {
            const current = all.find((x) => x.id === chosen) ?? null
            return (
              <div className="grid gap-4 lg:grid-cols-[20rem_1fr]" inert={settled}>
                <div className="grid content-start gap-2">
                  <Button size="lg" onClick={() => setOpening(true)}>
                    {t('bar.new')}
                  </Button>
                  {all.length === 0 && <EmptyState title={t('bar.empty')} body={t('bar.empty_hint')} />}
                  <ul className="grid gap-2">
                    {all.map((tab) => (
                      <li key={tab.id}>
                        <TabTile tab={tab} on={tab.id === current?.id} onClick={() => setChosen(tab.id)} />
                      </li>
                    ))}
                  </ul>
                </div>
                {current ? (
                  <OpenTab key={current.id} tab={current} />
                ) : (
                  all.length > 0 && <p className="text-ink-soft">{t('bar.choose')}</p>
                )}
              </div>
            )
          }}
        </QueryView>
      </ScreenBody>
      {opening && (
        <NewTab
          onClose={() => setOpening(false)}
          onDone={(id) => {
            settle()
            setChosen(id)
            setOpening(false)
          }}
        />
      )}
    </div>
  )
}

function TabTile({ tab, on, onClick }: { tab: Tab; on: boolean; onClick: () => void }) {
  const t = useT('nightlife')
  const format = useFormat()
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cx(
        'min-h-16 w-full rounded-card border p-3 text-start',
        on ? 'border-brand bg-brand-soft' : 'border-line bg-surface hover:bg-sunken',
      )}
    >
      <span className="flex justify-between gap-2">
        <span className="font-semibold">{tab.name}</span>
        <span className="num">{format.money(tab.totalFils)}</span>
      </span>
      <span className="block text-sm text-ink-soft">
        {tab.tableNames.join(', ') || t('bar.no_table')}
        {tab.holdState === 'held' ? ` · ${t('bar.hold', { amount: format.money(tab.holdFils) })}` : ''}
      </span>
      {tab.holdUnconfirmed && (
        <span className="block text-sm font-medium text-warn">{t('bar.unconfirmed')}</span>
      )}
      {tab.overHold && <span className="block text-sm font-medium text-warn">{t('bar.over_hold')}</span>}
      {tab.status === 'walked_out' && (
        <span className="block text-sm font-medium text-danger">
          {t('bar.walked_out', { amount: format.money(tab.walkoutFils) })}
        </span>
      )}
    </button>
  )
}

function useTables() {
  return useApi(floorApi.listTables)
}

function SameCode({ error, busy, onYes }: { error: unknown; busy: boolean; onYes: () => void }) {
  const t = useT('nightlife')
  return (
    <div className="grid gap-2 rounded-card border border-line bg-warn-soft p-3" role="alert">
      <p className="font-medium text-warn">
        {t('errors.hold_code_in_use', {
          name: error instanceof ApiError ? String(error.details.name ?? '') : '',
        })}
      </p>
      <Button size="lg" variant="secondary" busy={busy} onClick={onYes}>
        {t('bar.same_code')}
      </Button>
    </div>
  )
}

function NewTab({ onClose, onDone }: { onClose: () => void; onDone: (id: string) => void }) {
  const t = useT('nightlife')
  const errorText = useErrorText('nightlife')
  const toast = useToast()
  const tables = useTables()
  const [name, setName] = useState('')
  const [tableId, setTableId] = useState('')
  const [covers, setCovers] = useState('')
  const [wristband, setWristband] = useState('')
  const [hold, setHold] = useState<number | null>(null)
  const [code, setCode] = useState('')
  const open = useAction(nightlifeApi.openTab, {
    refreshes: REFRESH,
    once: true,
    onDone: (r) => onDone(r.id),
  })
  // The server asks before one code of the card machine stands on two open tabs.
  const asked = open.error?.code === 'hold_code_in_use'
  const send = (sameCodeMeant: boolean) =>
    open.mutate(
      {
        body: {
          name,
          tableId: tableId || null,
          ...(tableId && Number(covers) > 0 ? { covers: Math.floor(Number(covers)) } : {}),
          wristband: wristband.trim() || null,
          card: hold ? { amountFils: hold, approvalCode: code, sameCodeMeant } : null,
        },
      },
      {
        onError: (e) => {
          if (e.code !== 'hold_code_in_use') toast('error', errorText(e))
        },
      },
    )
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('bar.new')}
      footer={
        <Button
          size="lg"
          busy={open.isPending}
          disabled={!name.trim() && !tableId && !wristband.trim()}
          onClick={() => send(false)}
        >
          {t('bar.open')}
        </Button>
      }
    >
      <div className="grid gap-3">
        <TextField label={t('bar.name')} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        <SelectField
          label={t('bar.table')}
          value={tableId}
          onChange={(e) => setTableId(e.target.value)}
          options={[
            { value: '', label: t('bar.no_table') },
            ...(tables.data ?? []).map((x) => ({ value: x.id, label: x.name })),
          ]}
        />
        {tableId && (
          <TextField
            label={t('bar.covers')}
            value={covers}
            inputMode="numeric"
            dir="ltr"
            onChange={(e) => setCovers(e.target.value)}
          />
        )}
        <TextField
          label={t('door.wristband')}
          value={wristband}
          dir="ltr"
          onChange={(e) => setWristband(e.target.value)}
        />
        {asked && <SameCode error={open.error} busy={open.isPending} onYes={() => send(true)} />}
        <MoneyField label={t('bar.hold_amount')} value={hold} onChange={setHold} />
        {hold ? (
          <TextField
            label={t('bar.approval')}
            value={code}
            dir="ltr"
            onChange={(e) => setCode(e.target.value)}
          />
        ) : null}
      </div>
    </Dialog>
  )
}

type Ask = 'move' | 'hold' | 'credit' | 'walkout' | 'writeoff' | 'tokens' | 'keep' | 'giveup' | null

function OpenTab({ tab }: { tab: Tab }) {
  const t = useT('nightlife')
  const format = useFormat()
  const localName = useLocalName()
  const toast = useToast()
  const errorText = useErrorText('nightlife')
  const { can } = useSession()
  const order = useApi(orderingApi.order, { params: { id: tab.orderId }, live: ['ordering'] })
  const [ask, setAsk] = useState<Ask>(null)
  // A second press must not land on what was under the dialog.
  const [settled, settle] = useSettled()
  const done = () => {
    settle()
    setAsk(null)
  }
  const [picked, setPicked] = useState<OrderLine | null>(null)
  const failed = { onError: (e: unknown) => toast('error', errorText(e)) }
  const act = { refreshes: REFRESH }
  const adds = { ...act, once: true as const }
  // Two mojitos are two taps. A whole round again is one button, pressed once.
  const drink = useAction(nightlifeApi.addDrink, { ...adds, perTap: true })
  const repeat = useAction(nightlifeApi.repeatRound, adds)
  // What is then owed to the card terminal is read from the server, not from these answers.
  const terminal = { refreshes: [...REFRESH, nightlifeApi.terminalTasks] }
  const release = useAction(nightlifeApi.releaseHold, terminal)
  const collect = useAction(nightlifeApi.collectDebt, { ...act, once: { id: 'paymentId' } })
  const keep = useAction(nightlifeApi.keepTab, act)
  const giveUp = useAction(nightlifeApi.writeOffTab, terminal)
  const close = useAction(nightlifeApi.closeTab, terminal)
  const id = useIdQuestion(order.data ?? null)
  // Alcohol asks for an ID once per tab, as on every other till screen. Then the same tap goes through.
  const askOrFail = (retry: () => void) => ({
    onError: (e: unknown) => {
      if (!id.ask(e, retry, tab.orderId)) toast('error', errorText(e))
    },
  })
  const again = () => repeat.mutate({ params }, askOrFail(again))
  const pour = (menuItemId: string, name: string) =>
    drink.mutate(
      { params, body: { menuItemId } },
      {
        onSuccess: () => toast('done', t('bar.added', { name })),
        ...askOrFail(() => pour(menuItemId, name)),
      },
    )
  const open = tab.status === 'open'
  const toPay = order.data?.checks.find((c) => c.status === 'open')
  const lines = (order.data?.lines ?? []).filter((l) => l.state === 'sent' || l.state === 'draft')
  const params = { id: tab.id }

  return (
    <div className="grid content-start gap-3" inert={settled}>
      <div className="rounded-card border border-line bg-surface p-3">
        <h2 className="text-lg font-semibold">{tab.name}</h2>
        <p className="text-ink-soft">
          {t('bar.total')} <span className="font-semibold num">{format.money(tab.totalFils)}</span>
        </p>
        {tab.depositFils > 0 && (
          <p className="text-ink-soft">{t('bar.deposit', { amount: format.money(tab.depositFils) })}</p>
        )}
        <Holds holds={tab.holds} />
        {tab.holdUnconfirmed && <p className="text-sm text-warn">{t('bar.unconfirmed_note')}</p>}
        <div className="mt-2 flex flex-wrap gap-2">
          {open && (
            <>
              <Button size="lg" busy={repeat.isPending} disabled={lines.length === 0} onClick={again}>
                {t('bar.repeat')}
              </Button>
              <WristbandButton orderId={tab.orderId} />
              <Button size="lg" variant="secondary" onClick={() => setAsk('move')}>
                {t('bar.move')}
              </Button>
              <Button size="lg" variant="secondary" onClick={() => setAsk('hold')}>
                {tab.holdState === 'held' ? t('bar.top_up') : t('bar.card')}
              </Button>
              {tab.holdState === 'held' && (
                <Button size="lg" variant="secondary" onClick={() => release.mutate({ params }, failed)}>
                  {t('bar.release')}
                </Button>
              )}
              <Button size="lg" variant="secondary" onClick={() => setAsk('credit')}>
                {t('bar.credit')}
              </Button>
              <LinkButton size="lg" variant="secondary" to={`/pos/order/${tab.orderId}`}>
                {t('bar.order')}
              </LinkButton>
              {toPay && can('payments.take') && (
                <LinkButton size="lg" to={`/pos/pay/${toPay.id}`}>
                  {t('bar.pay')}
                </LinkButton>
              )}
              {lines.length === 0 && (
                <Button
                  size="lg"
                  variant="secondary"
                  busy={close.isPending}
                  onClick={() => close.mutate({ params }, failed)}
                >
                  {t('bar.close_empty')}
                </Button>
              )}
              {can('nightlife.floor') && (
                <Button size="lg" variant="danger" onClick={() => setAsk('walkout')}>
                  {t('bar.walkout')}
                </Button>
              )}
              {can('nightlife.manage') && (
                <>
                  <Button size="lg" variant="quiet" onClick={() => setAsk('keep')}>
                    {t('bar.keep_open')}
                  </Button>
                  <Button size="lg" variant="quiet" onClick={() => setAsk('giveup')}>
                    {t('bar.give_up')}
                  </Button>
                </>
              )}
            </>
          )}
          {tab.status === 'walked_out' && (
            <>
              {can('payments.take') &&
                (['cash', 'card'] as const).map((method) => (
                  <Button
                    key={method}
                    size="lg"
                    busy={collect.isPending}
                    onClick={() => collect.mutate({ params, body: { paymentId: newId(), method } }, failed)}
                  >
                    {t(`bar.collect.${method}`)}
                  </Button>
                ))}
              {can('nightlife.manage') && (
                <Button size="lg" variant="danger" onClick={() => setAsk('writeoff')}>
                  {t('bar.write_off')}
                </Button>
              )}
            </>
          )}
        </div>
      </div>

      <section className="rounded-card border border-line bg-surface p-3" aria-label={t('bar.lines')}>
        <h3 className="mb-1 font-semibold">{t('bar.lines')}</h3>
        {lines.length === 0 ? (
          <p className="text-ink-soft">{t('bar.nothing')}</p>
        ) : (
          <ul className="divide-y divide-line">
            {lines.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center gap-2 py-1">
                <span className="flex-1">
                  <span className="num">{format.number(l.qty / 1000)} ×</span> {localName(l)}
                </span>
                <span className="num">{format.money(l.amountFils)}</span>
                {open && l.amountFils > 0 && (
                  <Button size="lg" variant="quiet" onClick={() => setPicked(l)}>
                    {can('nightlife.comp') ? t('bar.comp') : t('bar.token')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {open && <BottlePackages orderId={tab.orderId} />}
      {order.data && <KeepBottles order={order.data} guestName={tab.name} />}
      {open && <Drinks onPick={pour} />}
      {open && can('nightlife.comp') && (
        <Button size="lg" variant="quiet" onClick={() => setAsk('tokens')}>
          {t('bar.tokens')}
        </Button>
      )}

      {id.dialog}
      {(ask === 'keep' || ask === 'giveup') && (
        <ReasonDialog
          title={t(ask === 'keep' ? 'bar.keep_open' : 'bar.give_up')}
          confirm={t(ask === 'keep' ? 'bar.keep_open' : 'bar.give_up')}
          busy={keep.isPending || giveUp.isPending}
          onClose={() => done()}
          onConfirm={(reason) => {
            if (ask === 'keep') {
              keep.mutate({ params, body: { reason } }, { ...failed, onSuccess: () => done() })
              return
            }
            giveUp.mutate({ params, body: { reason } }, { ...failed, onSuccess: () => done() })
          }}
        />
      )}
      {ask === 'move' && <Move tab={tab} onClose={() => done()} />}
      {ask === 'hold' && <Hold tab={tab} onClose={() => done()} />}
      {ask === 'credit' && <Credit tab={tab} onClose={() => done()} />}
      {ask === 'tokens' && <Tokens onClose={() => done()} />}
      {ask === 'walkout' && <WalkOut tab={tab} onClose={() => done()} />}
      {ask === 'writeoff' && <WriteOff tab={tab} onClose={() => done()} />}
      {picked && <Give tab={tab} line={picked} onClose={() => setPicked(null)} />}
    </div>
  )
}

/** Two taps: the tab, then the drink. The most sold come first. */
function Drinks({ onPick }: { onPick: (id: string, name: string) => void }) {
  const t = useT('nightlife')
  const format = useFormat()
  const localName = useLocalName()
  const menu = useApi(catalogApi.sellableMenu, { query: { channel: 'counter' }, live: ['catalog'] })
  const popular = useApi(orderingApi.popularItems)
  const rank = new Map((popular.data ?? []).map((id, i) => [id, i]))
  const drinks = (menu.data?.items ?? [])
    // Set menus need their choices made: bottle packages have their own buttons.
    .filter(
      (i) =>
        (i.type === 'drink' || i.type === 'alcohol') && i.soldBy === 'portion' && i.comboSteps.length === 0,
    )
    .sort((a, b) => (rank.get(a.id) ?? 999) - (rank.get(b.id) ?? 999))
  return (
    <section aria-label={t('bar.drinks')}>
      <h3 className="mb-2 font-semibold">{t('bar.drinks')}</h3>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-2">
        {drinks.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              onClick={() => onPick(item.id, localName(item))}
              className="flex min-h-20 w-full flex-col justify-between rounded-card border border-line bg-surface p-3 text-start hover:bg-sunken"
            >
              <span className="text-lg font-medium">{localName(item)}</span>
              <span className="text-sm text-ink-soft num">{format.money(item.priceFils)}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

function Move({ tab, onClose }: { tab: Tab; onClose: () => void }) {
  const t = useT('nightlife')
  const errorText = useErrorText('nightlife')
  const toast = useToast()
  const tables = useTables()
  // Asked only when the table chosen has a minimum for each guest.
  const [covers, setCovers] = useState<string | null>(null)
  const move = useAction(nightlifeApi.moveTab, {
    refreshes: REFRESH,
    onDone: () => {
      toast('done', t('bar.moved'))
      onClose()
    },
  })
  return (
    <Dialog open onClose={onClose} title={t('bar.move')}>
      {covers !== null && (
        <div className="mb-3">
          <p className="mb-2 font-medium text-warn" role="alert">
            {t('bar.covers_then_table')}
          </p>
          <TextField
            label={t('bar.covers')}
            value={covers}
            inputMode="numeric"
            dir="ltr"
            autoFocus
            onChange={(e) => setCovers(e.target.value.replace(/\D/g, ''))}
          />
        </div>
      )}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(6rem,1fr))] gap-2">
        {(tables.data ?? []).map((x) => (
          <Button
            key={x.id}
            size="lg"
            variant="secondary"
            onClick={() =>
              move.mutate(
                {
                  params: { id: tab.id },
                  body: { tableId: x.id, ...(Number(covers) > 0 ? { covers: Number(covers) } : {}) },
                },
                {
                  onError: (e) => {
                    if (e.code === 'covers_needed') setCovers(covers ?? '')
                    else toast('error', errorText(e))
                  },
                },
              )
            }
          >
            {x.name}
          </Button>
        ))}
      </div>
    </Dialog>
  )
}

function Hold({ tab, onClose }: { tab: Tab; onClose: () => void }) {
  const t = useT('nightlife')
  const errorText = useErrorText('nightlife')
  const toast = useToast()
  const [amount, setAmount] = useState<number | null>(null)
  const [code, setCode] = useState('')
  const hold = useAction(nightlifeApi.topUpHold, { refreshes: REFRESH, once: true, onDone: onClose })
  const send = (sameCodeMeant: boolean) =>
    hold.mutate(
      { params: { id: tab.id }, body: { amountFils: amount ?? 0, approvalCode: code, sameCodeMeant } },
      {
        onError: (e) => {
          if (e.code !== 'hold_code_in_use') toast('error', errorText(e))
        },
      },
    )
  return (
    <Dialog
      open
      onClose={onClose}
      title={tab.holdState === 'held' ? t('bar.top_up') : t('bar.card')}
      footer={
        <Button size="lg" busy={hold.isPending} disabled={!amount} onClick={() => send(false)}>
          {t('bar.card')}
        </Button>
      }
    >
      <div className="grid gap-3">
        {hold.error?.code === 'hold_code_in_use' && (
          <SameCode error={hold.error} busy={hold.isPending} onYes={() => send(true)} />
        )}
        <MoneyField label={t('bar.hold_amount')} value={amount} onChange={setAmount} autoFocus />
        <TextField
          label={t('bar.approval')}
          value={code}
          dir="ltr"
          onChange={(e) => setCode(e.target.value)}
        />
      </div>
    </Dialog>
  )
}

function Credit({ tab, onClose }: { tab: Tab; onClose: () => void }) {
  const t = useT('nightlife')
  const format = useFormat()
  const errorText = useErrorText('nightlife')
  const toast = useToast()
  const [wristband, setWristband] = useState('')
  const use = useAction(nightlifeApi.useCredit, {
    refreshes: REFRESH,
    onDone: (r) => {
      toast('done', t('bar.credit_used', { amount: format.money(r.usedFils) }))
      onClose()
    },
  })
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('bar.credit')}
      footer={
        <Button
          size="lg"
          disabled={!wristband.trim()}
          busy={use.isPending}
          onClick={() =>
            use.mutate(
              { params: { id: tab.orderId }, body: { wristband: wristband.trim() } },
              { onError: (e) => toast('error', errorText(e)) },
            )
          }
        >
          {t('bar.credit')}
        </Button>
      }
    >
      <TextField
        label={t('door.wristband')}
        value={wristband}
        dir="ltr"
        autoFocus
        onChange={(e) => setWristband(e.target.value)}
      />
    </Dialog>
  )
}

/** Free: by a manager within their limit, or by a drink token. */
function Give({ tab, line, onClose }: { tab: Tab; line: OrderLine; onClose: () => void }) {
  const t = useT('nightlife')
  const format = useFormat()
  const localName = useLocalName()
  const errorText = useErrorText('nightlife')
  const toast = useToast()
  const { can } = useSession()
  const manager = can('nightlife.comp')
  const left = useApi(nightlifeApi.compLeft, { enabled: manager })
  const [reason, setReason] = useState('')
  const [code, setCode] = useState('')
  const comp = useAction(nightlifeApi.giveComp, { refreshes: REFRESH, onDone: onClose })
  const token = useAction(nightlifeApi.redeemToken, { refreshes: REFRESH, onDone: onClose })
  const failed = { onError: (e: unknown) => toast('error', errorText(e)) }
  return (
    <Dialog open onClose={onClose} title={localName(line)}>
      <div className="grid gap-4">
        {manager && (
          <div className="grid gap-2">
            <p className="text-sm text-ink-soft">{t('comp.not_towards_minimum')}</p>
            {left.data && (
              <p className="text-sm text-ink-soft">
                {t('bar.comp_left', {
                  amount: format.money(Math.max(0, left.data.limitFils - left.data.usedFils)),
                })}
              </p>
            )}
            <TextField
              label={t('bar.comp_reason')}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
            <Button
              size="lg"
              disabled={!reason.trim()}
              busy={comp.isPending}
              onClick={() =>
                comp.mutate({ body: { orderId: tab.orderId, lineId: line.id, note: reason } }, failed)
              }
            >
              {t('bar.comp')}
            </Button>
          </div>
        )}
        <div className="grid gap-2">
          <TextField
            label={t('bar.token_code')}
            value={code}
            dir="ltr"
            onChange={(e) => setCode(e.target.value.toUpperCase())}
          />
          <Button
            size="lg"
            variant="secondary"
            disabled={code.length < 3}
            busy={token.isPending}
            onClick={() => token.mutate({ body: { orderId: tab.orderId, lineId: line.id, code } }, failed)}
          >
            {t('bar.token')}
          </Button>
        </div>
      </div>
    </Dialog>
  )
}

function Tokens({ onClose }: { onClose: () => void }) {
  const t = useT('nightlife')
  const errorText = useErrorText('nightlife')
  const toast = useToast()
  const [count, setCount] = useState('1')
  const [forName, setForName] = useState('')
  // The form stays as it was: a second press would make as many again.
  const [settled, settle] = useSettled()
  const make = useAction(nightlifeApi.issueTokens, {
    refreshes: [nightlifeApi.compLeft],
    once: true,
    onDone: settle,
  })
  return (
    <Dialog open onClose={onClose} title={t('bar.tokens')}>
      <div className="grid gap-3">
        <TextField
          label={t('bar.tokens_count')}
          value={count}
          dir="ltr"
          inputMode="numeric"
          onChange={(e) => setCount(e.target.value.replace(/\D/g, ''))}
        />
        <TextField label={t('bar.tokens_for')} value={forName} onChange={(e) => setForName(e.target.value)} />
        <Button
          size="lg"
          disabled={!Number(count) || settled}
          busy={make.isPending}
          onClick={() =>
            make.mutate(
              { body: { count: Number(count), forName } },
              { onError: (e) => toast('error', errorText(e)) },
            )
          }
        >
          {t('bar.tokens')}
        </Button>
        {make.data && (
          <div role="status">
            <p className="text-ink-soft">{t('bar.tokens_made')}</p>
            <p className="text-2xl font-semibold num" dir="ltr">
              {make.data.codes.join('  ')}
            </p>
          </div>
        )}
      </div>
    </Dialog>
  )
}

function WalkOut({ tab, onClose }: { tab: Tab; onClose: () => void }) {
  const t = useT('nightlife')
  const errorText = useErrorText('nightlife')
  const toast = useToast()
  const [code, setCode] = useState('')
  const walk = useAction(nightlifeApi.walkOut, {
    refreshes: [...REFRESH, nightlifeApi.terminalTasks],
    onDone: onClose,
  })
  // Before it is confirmed: what will have to be taken on the terminal, hold by hold.
  let left = Math.max(0, tab.openFils - tab.depositFils)
  const toTake: TerminalTask[] = []
  for (const hold of tab.holdUnconfirmed ? tab.holds : []) {
    const amountFils = Math.min(hold.amountFils, left)
    left -= amountFils
    if (amountFils > 0) toTake.push({ action: 'take', name: tab.name, amountFils, code: hold.ref })
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('bar.walkout')}
      description={t('bar.walkout_body')}
      footer={
        <Button
          size="lg"
          variant="danger"
          busy={walk.isPending}
          onClick={() =>
            walk.mutate(
              { params: { id: tab.id }, body: { approvalCode: code } },
              { onError: (e) => toast('error', errorText(e)) },
            )
          }
        >
          {t('bar.walkout')}
        </Button>
      }
    >
      <div className="mb-3 empty:hidden">
        <TerminalTasks tasks={toTake} />
      </div>
      {tab.holds.length > 1 && (
        <div className="mb-3 grid gap-1">
          <p className="text-sm text-ink-soft">{t('bar.holds_to_take')}</p>
          <Holds holds={tab.holds} />
        </div>
      )}
      {tab.holdState === 'held' && (
        <TextField
          label={t('bar.approval')}
          value={code}
          dir="ltr"
          onChange={(e) => setCode(e.target.value)}
        />
      )}
    </Dialog>
  )
}

/** Each time the card was held: the code to type on the terminal, and how much it covers. */
function Holds({ holds }: { holds: Tab['holds'] }) {
  const format = useFormat()
  return (
    <ul className="text-sm">
      {holds.map((h) => (
        <li key={h.ref}>
          <bdi className="num">{h.ref}</bdi> · <span className="num">{format.money(h.amountFils)}</span>
        </li>
      ))}
    </ul>
  )
}

function WriteOff({ tab, onClose }: { tab: Tab; onClose: () => void }) {
  const t = useT('nightlife')
  const errorText = useErrorText('nightlife')
  const toast = useToast()
  const write = useAction(nightlifeApi.writeOff, { refreshes: REFRESH, onDone: onClose })
  return (
    <ConfirmDialog
      open
      onClose={onClose}
      title={t('bar.write_off')}
      body={t('bar.write_off_body')}
      action={t('bar.write_off')}
      busy={write.isPending}
      onConfirm={() =>
        write.mutate({ params: { id: tab.id } }, { onError: (e) => toast('error', errorText(e)) })
      }
    />
  )
}
