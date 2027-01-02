import { bakeryApi, type CakeOrder, catalogApi, type SellableItem } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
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
import { type CakeLine, useCakeDraft } from './cake-draft.ts'
import { CountField, ItemPicker } from './common.tsx'

/** Takes an order for a later day, or changes one that is not made yet. */
export function CakeForm({ start, onClose }: { start: CakeOrder | null; onClose: () => void }) {
  const t = useT('segments')
  const name = useLocalName()
  const toast = useToast()
  const errorText = useErrorText('segments')
  const menu = useApi(catalogApi.sellableMenu, { query: { channel: 'counter' } })
  const items = new Map<string, SellableItem>((menu.data?.items ?? []).map((i) => [i.id, i]))
  const { draft, change, forget, resumed } = useCakeDraft(start)
  const { id, paymentId, dueDay, dueTime, who, phone, lines, note, photo, deposit, method } = draft
  const [uploading, setUploading] = useState(false)
  const save = useAction(bakeryApi.takeOrder, {
    refreshes: [bakeryApi.orders, bakeryApi.production],
    once: true,
    onDone: () => {
      forget()
      onClose()
    },
  })

  const choose = async (file: File | undefined) => {
    if (!file) return
    setUploading(true)
    try {
      // Not public: it is the guest's own picture.
      change({ photo: (await uploadFile(file, { isPublic: false })).id })
    } catch (error) {
      toast('error', errorText(error))
    } finally {
      setUploading(false)
    }
  }
  const setLines = (edit: (all: CakeLine[]) => CakeLine[]) => change((now) => ({ lines: edit(now.lines) }))
  const chosen = (l: CakeLine) => {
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
            onChange={(e) => change({ dueDay: e.target.value })}
          />
          <TextField
            label={t('bakery.due_time')}
            type="time"
            value={dueTime}
            onChange={(e) => change({ dueTime: e.target.value })}
          />
        </div>
        <TextField label={t('name')} required value={who} onChange={(e) => change({ who: e.target.value })} />
        <TextField
          label={t('phone')}
          type="tel"
          dir="ltr"
          value={phone}
          onChange={(e) => change({ phone: e.target.value })}
        />
        <ItemPicker
          label={t('bakery.add_item')}
          value=""
          onChange={(menuItemId) =>
            menuItemId &&
            change((now) => ({
              lines: [...now.lines, { key: newId(), menuItemId, amount: 1, options: null }],
            }))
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
        <TextArea
          label={t('bakery.design')}
          value={note}
          onChange={(e) => change({ note: e.target.value })}
        />
        <label className="grid gap-1.5 text-sm font-medium">
          {t(photo ? 'bakery.photo_change' : 'bakery.photo')}
          <input type="file" accept="image/*" onChange={(e) => void choose(e.target.files?.[0])} />
        </label>
        {start && start.depositFils > 0 ? null : (
          <div className="grid gap-3 sm:grid-cols-2">
            <MoneyField
              label={t('bakery.deposit')}
              value={deposit}
              onChange={(value) => change({ deposit: value })}
            />
            <SelectField
              label={t('catering.how_paid')}
              value={method}
              onChange={(e) => change({ method: e.target.value as 'cash' })}
              options={(['cash', 'card'] as const).map((m) => ({
                value: m,
                label: t(`catering.method.${m}`),
              }))}
            />
          </div>
        )}
        {save.error && (
          <p role="alert" className="rounded-card border-2 border-warn bg-warn-soft p-3 font-semibold">
            {t('bakery.not_saved')} {errorText(save.error)}
          </p>
        )}
        <Button type="submit" size="lg" busy={save.isPending || uploading} disabled={!ready}>
          {t('bakery.save_order')}
        </Button>
        {resumed && (
          <Button
            variant="quiet"
            onClick={() => {
              forget()
              onClose()
            }}
          >
            {t('bakery.discard')}
          </Button>
        )}
      </form>
    </Dialog>
  )
}
