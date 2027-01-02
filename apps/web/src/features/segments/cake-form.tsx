import { bakeryApi, type CakeOrder, catalogApi, type SellableItem } from '@mubinflow/contracts'
import { addDays, type Fils, newId } from '@mubinflow/core'
import { type FormEvent, useState } from 'react'
import { defaultOptions } from '@/features/ordering/basket.ts'
import { complete, Options } from '@/features/ordering/item-sheet.tsx'
import { uploadFile, useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import {
  Button,
  Dialog,
  MoneyField,
  SelectField,
  TextArea,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'
import { CountField, ItemPicker, todayDate } from './common.tsx'

interface Line {
  key: string
  menuItemId: string
  /** Pieces, or grams for things sold by weight. */
  amount: number | null
  /** What the menu asks: a size, a flavour. Null until touched: the menu's own defaults. */
  options: { optionId: string; qty: number }[] | null
}

/** Takes an order for a later day, or changes one that is not made yet. */
export function CakeForm({ start, onClose }: { start: CakeOrder | null; onClose: () => void }) {
  const t = useT('segments')
  const name = useLocalName()
  const toast = useToast()
  const errorText = useErrorText('segments')
  const menu = useApi(catalogApi.sellableMenu, { query: { channel: 'counter' } })
  const items = new Map<string, SellableItem>((menu.data?.items ?? []).map((i) => [i.id, i]))
  const [id] = useState(() => start?.id ?? newId())
  const [paymentId] = useState(newId)
  const [dueDay, setDueDay] = useState(start?.dueDay ?? addDays(todayDate(), 1))
  const [dueTime, setDueTime] = useState(start?.dueTime ?? '')
  const [who, setWho] = useState(start?.name ?? '')
  const [phone, setPhone] = useState(start?.phone ?? '')
  const [lines, setLines] = useState<Line[]>(
    () =>
      start?.lines.map((l) => ({
        key: newId(),
        menuItemId: l.menuItemId,
        amount: l.qty / 1_000,
        options: l.options.length ? l.options.map((o) => ({ optionId: o.optionId, qty: o.qty })) : null,
      })) ?? [],
  )
  const [note, setNote] = useState(start?.designNote ?? '')
  const [photo, setPhoto] = useState(start?.photoFileId ?? null)
  const [uploading, setUploading] = useState(false)
  const [deposit, setDeposit] = useState<Fils | null>(null)
  const [method, setMethod] = useState<'cash' | 'card'>('cash')
  const save = useAction(bakeryApi.takeOrder, {
    refreshes: [bakeryApi.orders, bakeryApi.production],
    once: true,
    onDone: onClose,
  })

  const choose = async (file: File | undefined) => {
    if (!file) return
    setUploading(true)
    try {
      // Not public: it is the guest's own picture.
      setPhoto((await uploadFile(file, { isPublic: false })).id)
    } catch (error) {
      toast('error', errorText(error))
    } finally {
      setUploading(false)
    }
  }
  const chosen = (l: Line) => {
    const item = items.get(l.menuItemId)
    return l.options ?? (item ? defaultOptions(item) : [])
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    save.mutate(
      {
        params: { id },
        body: {
          dueDay,
          dueTime,
          name: who,
          phone,
          lines: lines.map((l) => ({
            menuItemId: l.menuItemId,
            qty: (l.amount ?? 0) * 1_000,
            options: chosen(l),
          })),
          designNote: note,
          photoFileId: photo,
          deposit: deposit ? { paymentId, method, amountFils: deposit } : null,
        },
      },
      { onError: (e) => toast('error', errorText(e)) },
    )
  }
  const answered = lines.every((l) => {
    const item = items.get(l.menuItemId)
    return !item || complete(item, chosen(l))
  })
  const ready = who.trim() && lines.length > 0 && lines.every((l) => l.amount) && answered
  return (
    <Dialog open onClose={onClose} title={t(start ? 'bakery.edit_order' : 'bakery.new_order')} kind="panel">
      <form onSubmit={submit} className="grid gap-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField
            label={t('bakery.due_day')}
            type="date"
            required
            value={dueDay}
            onChange={(e) => setDueDay(e.target.value)}
          />
          <TextField
            label={t('bakery.due_time')}
            type="time"
            value={dueTime}
            onChange={(e) => setDueTime(e.target.value)}
          />
        </div>
        <TextField label={t('name')} required value={who} onChange={(e) => setWho(e.target.value)} />
        <TextField
          label={t('phone')}
          type="tel"
          dir="ltr"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
        />
        <ItemPicker
          label={t('bakery.add_item')}
          value=""
          onChange={(menuItemId) =>
            menuItemId && setLines((all) => [...all, { key: newId(), menuItemId, amount: 1, options: null }])
          }
        />
        {lines.map((l, i) => {
          const item = items.get(l.menuItemId)
          return (
            <div key={l.key} className="flex flex-wrap items-end gap-2">
              <div className="min-w-48 flex-1">
                <CountField
                  label={`${item ? name(item) : '…'} (${t(item?.soldBy === 'weight' ? 'bakery.in_grams' : 'bakery.pieces')})`}
                  value={l.amount}
                  onChange={(amount) =>
                    setLines((all) => all.map((x, j) => (j === i ? { ...x, amount } : x)))
                  }
                />
              </div>
              <Button variant="quiet" onClick={() => setLines((all) => all.filter((_, j) => j !== i))}>
                {t('catering.remove_line')}
              </Button>
              {item && item.groups.length > 0 && (
                <div className="grid w-full gap-3 rounded-card border border-line p-3">
                  <Options
                    item={item}
                    chosen={chosen(l)}
                    onChange={(options) =>
                      setLines((all) => all.map((x, j) => (j === i ? { ...x, options } : x)))
                    }
                  />
                </div>
              )}
            </div>
          )
        })}
        <TextArea label={t('bakery.design')} value={note} onChange={(e) => setNote(e.target.value)} />
        <label className="grid gap-1.5 text-sm font-medium">
          {t(photo ? 'bakery.photo_change' : 'bakery.photo')}
          <input type="file" accept="image/*" onChange={(e) => void choose(e.target.files?.[0])} />
        </label>
        {start && start.depositFils > 0 ? null : (
          <div className="grid gap-3 sm:grid-cols-2">
            <MoneyField label={t('bakery.deposit')} value={deposit} onChange={setDeposit} />
            <SelectField
              label={t('catering.how_paid')}
              value={method}
              onChange={(e) => setMethod(e.target.value as 'cash')}
              options={(['cash', 'card'] as const).map((m) => ({
                value: m,
                label: t(`catering.method.${m}`),
              }))}
            />
          </div>
        )}
        <Button type="submit" size="lg" busy={save.isPending || uploading} disabled={!ready}>
          {t('bakery.save_order')}
        </Button>
      </form>
    </Dialog>
  )
}
