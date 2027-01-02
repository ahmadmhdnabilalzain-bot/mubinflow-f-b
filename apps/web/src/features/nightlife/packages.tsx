import {
  catalogApi,
  nightlifeApi,
  type Order,
  orderingApi,
  type SellableItem,
  type SellableMenu,
} from '@mubinflow/contracts'
import { Minus, Plus, Wine } from 'lucide-react'
import { useState } from 'react'
import { useIdQuestion } from '@/features/ordering/id-question.tsx'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, Dialog, IconButton, TextField, useErrorText, useToast } from '@/shared/ui'
import { useSettled } from './use-settled.ts'

type Step = SellableItem['comboSteps'][number]
type Counts = Record<string, Record<string, number>>

/** Each step starts filled with its first choice, so that a package is often one tap and done. */
const defaults = (item: SellableItem): Counts =>
  Object.fromEntries(
    item.comboSteps.map((step) => [
      step.id,
      step.choices[0] ? { [step.choices[0].itemId]: Math.max(step.min, 0) } : {},
    ]),
  )

const picked = (counts: Counts, step: Step) =>
  Object.values(counts[step.id] ?? {}).reduce((sum, n) => sum + n, 0)

/** The bottle packages of this venue, sold onto one tab or table. */
export function BottlePackages({ orderId }: { orderId: string }) {
  const t = useT('nightlife')
  const format = useFormat()
  const localName = useLocalName()
  const toast = useToast()
  const errorText = useErrorText('nightlife')
  const settings = useApi(nightlifeApi.settings)
  const menu = useApi(catalogApi.sellableMenu, { query: { channel: 'counter' }, live: ['catalog'] })
  const [choosing, setChoosing] = useState<SellableItem | null>(null)
  const [settled, settle] = useSettled()
  const sell = useAction(nightlifeApi.sellPackage, {
    refreshes: [orderingApi.order, nightlifeApi.tabs, nightlifeApi.vipBoard],
    once: true,
    onDone: () => {
      settle()
      setChoosing(null)
    },
  })
  const id = useIdQuestion(null)
  const ids = settings.data?.settings.packageItemIds ?? []
  const packages = (menu.data?.items ?? []).filter((i) => ids.includes(i.id))
  if (packages.length === 0) return null

  const send = (item: SellableItem, counts: Counts) =>
    sell.mutate(
      {
        params: { id: orderId },
        body: {
          menuItemId: item.id,
          choices: item.comboSteps.flatMap((step) =>
            Object.entries(counts[step.id] ?? {}).flatMap(([menuItemId, n]) =>
              Array.from({ length: n }, () => ({ stepId: step.id, menuItemId })),
            ),
          ),
        },
      },
      {
        onSuccess: () => toast('done', t('bar.added', { name: localName(item) })),
        // Alcohol asks for an ID once per tab or table. Then the same package goes through.
        onError: (e) => {
          setChoosing(null)
          if (!id.ask(e, () => send(item, counts), orderId)) toast('error', errorText(e))
        },
      },
    )
  // Nothing to choose: no step offers more than one thing.
  const fixed = (item: SellableItem) => item.comboSteps.every((s) => s.choices.length === 1)

  return (
    <section aria-label={t('packages.title')}>
      <h3 className="mb-2 font-semibold">{t('packages.title')}</h3>
      <div className="flex flex-wrap gap-2">
        {packages.map((item) => (
          <Button
            key={item.id}
            size="lg"
            variant="secondary"
            disabled={sell.isPending || settled}
            icon={<Wine className="size-5" aria-hidden />}
            onClick={() => (fixed(item) ? send(item, defaults(item)) : setChoosing(item))}
          >
            {localName(item)} · {format.money(item.priceFils)}
          </Button>
        ))}
      </div>
      {choosing && menu.data && (
        <Mixers
          item={choosing}
          menu={menu.data}
          busy={sell.isPending}
          onClose={() => setChoosing(null)}
          onSend={(counts) => send(choosing, counts)}
        />
      )}
      {id.dialog}
    </section>
  )
}

function Mixers({
  item,
  menu,
  busy,
  onClose,
  onSend,
}: {
  item: SellableItem
  menu: SellableMenu
  busy: boolean
  onClose: () => void
  onSend: (counts: Counts) => void
}) {
  const t = useT('nightlife')
  const format = useFormat()
  const localName = useLocalName()
  const [counts, setCounts] = useState(() => defaults(item))
  const byId = new Map(menu.items.map((i) => [i.id, i]))
  const change = (step: Step, choice: string, by: number) =>
    setCounts((all) => ({
      ...all,
      [step.id]: { ...all[step.id], [choice]: Math.max(0, (all[step.id]?.[choice] ?? 0) + by) },
    }))
  const complete = item.comboSteps.every((s) => picked(counts, s) >= s.min && picked(counts, s) <= s.max)
  return (
    <Dialog
      open
      onClose={onClose}
      title={localName(item)}
      footer={
        <Button size="lg" disabled={!complete} busy={busy} onClick={() => onSend(counts)}>
          {t('packages.add')}
        </Button>
      }
    >
      <div className="grid gap-4">
        {item.comboSteps.map((step) => (
          <fieldset key={step.id} className="grid gap-1">
            <legend className="font-semibold">
              {localName(step)}{' '}
              <span className="text-sm text-ink-soft num">
                {picked(counts, step)}/{step.max}
              </span>
            </legend>
            {step.choices.map((choice) => {
              const dish = byId.get(choice.itemId)
              if (!dish) return null
              const n = counts[step.id]?.[choice.itemId] ?? 0
              return (
                <div key={choice.itemId} className="flex items-center gap-2">
                  <span className="flex-1">
                    {localName(dish)}
                    {choice.surchargeFils > 0 ? ` +${format.money(choice.surchargeFils)}` : ''}
                  </span>
                  <IconButton
                    size="lg"
                    label={t('packages.less', { name: localName(dish) })}
                    disabled={n === 0}
                    onClick={() => change(step, choice.itemId, -1)}
                  >
                    <Minus className="size-5" aria-hidden />
                  </IconButton>
                  <output className="w-8 text-center font-semibold num">{n}</output>
                  <IconButton
                    size="lg"
                    label={t('packages.more', { name: localName(dish) })}
                    disabled={picked(counts, step) >= step.max}
                    onClick={() => change(step, choice.itemId, 1)}
                  >
                    <Plus className="size-5" aria-hidden />
                  </IconButton>
                </div>
              )
            })}
          </fieldset>
        ))}
      </div>
    </Dialog>
  )
}

/** What of a package is left over is kept for the guest, under their name. */
export function KeepBottles({ order, guestName }: { order: Order; guestName: string }) {
  const t = useT('nightlife')
  const localName = useLocalName()
  const settings = useApi(nightlifeApi.settings)
  const [item, setItem] = useState<string | null>(null)
  const packages = settings.data?.settings.packageItemIds ?? []
  // The bottle is the part of a package poured from: the alcohol in it, else its first part.
  const bottles = order.lines
    .filter((l) => packages.includes(l.menuItemId) && (l.state === 'sent' || l.state === 'draft'))
    .flatMap((l) => (l.parts[0] ? [localName(l.parts[0])] : []))
  if (bottles.length === 0) return null
  return (
    <div className="flex flex-wrap gap-2">
      {bottles.map((name, i) => (
        <Button
          // The same bottle may be on the bill twice.
          // biome-ignore lint/suspicious/noArrayIndexKey: the list is made anew each time
          key={`${name}-${i}`}
          size="lg"
          variant="secondary"
          onClick={() => setItem(name)}
        >
          {t('packages.keep', { name })}
        </Button>
      ))}
      {item && <KeepDialog guestName={guestName} itemName={item} onClose={() => setItem(null)} />}
    </div>
  )
}

function KeepDialog({
  guestName,
  itemName,
  onClose,
}: {
  guestName: string
  itemName: string
  onClose: () => void
}) {
  const t = useT('nightlife')
  const toast = useToast()
  const errorText = useErrorText('nightlife')
  const [level, setLevel] = useState('50')
  const [place, setPlace] = useState('')
  const keep = useAction(nightlifeApi.storeBottle, {
    refreshes: [nightlifeApi.bottles],
    once: true,
    onDone: () => {
      toast('done', t('packages.kept'))
      onClose()
    },
  })
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('packages.keep', { name: itemName })}
      description={guestName}
      footer={
        <Button
          size="lg"
          disabled={!Number(level)}
          busy={keep.isPending}
          onClick={() =>
            keep.mutate(
              { body: { guestName, itemName, levelPct: Number(level), place } },
              { onError: (e) => toast('error', errorText(e)) },
            )
          }
        >
          {t('bottle.keep')}
        </Button>
      }
    >
      <div className="grid gap-3">
        <TextField
          label={t('bottle.level')}
          value={level}
          dir="ltr"
          inputMode="numeric"
          onChange={(e) => setLevel(e.target.value.replace(/\D/g, ''))}
        />
        <TextField label={t('bottle.place')} value={place} onChange={(e) => setPlace(e.target.value)} />
      </div>
    </Dialog>
  )
}

/** The order of a seated VIP table, for the host's screen. */
export function TableBottles({ orderId, guestName }: { orderId: string; guestName: string }) {
  const order = useApi(orderingApi.order, { params: { id: orderId }, live: ['ordering'] })
  return (
    <div className="grid gap-2">
      <BottlePackages orderId={orderId} />
      {order.data && <KeepBottles order={order.data} guestName={guestName} />}
    </div>
  )
}
