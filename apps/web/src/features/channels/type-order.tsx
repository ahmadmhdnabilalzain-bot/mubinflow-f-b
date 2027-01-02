/**
 * Typing in an order from an app's tablet. Made to be quicker than writing it on paper: the app stays chosen, the
 * number, a tap on each dish, send.
 */
import { type AppMenuItem, channelsApi, type DeliveryAppAccount } from '@mubinflow/contracts'
import { Minus } from 'lucide-react'
import { useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Button,
  CheckboxField,
  Dialog,
  IconButton,
  MoneyField,
  SelectField,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

const REMEMBERED = 'mf.channels.app'

interface Chosen {
  key: string
  dish: AppMenuItem
  optionIds: string[]
  qty: number
}

export function TypeOrderDialog({ apps, onClose }: { apps: DeliveryAppAccount[]; onClose: () => void }) {
  const t = useT('channels')
  const { lang } = useI18n()
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('channels')
  const remembered = localStorage.getItem(REMEMBERED)
  const [appId, setAppId] = useState(apps.find((a) => a.id === remembered)?.id ?? apps[0]?.id ?? '')
  const [code, setCode] = useState('')
  const [search, setSearch] = useState('')
  const [lines, setLines] = useState<Chosen[]>([])
  const [note, setNote] = useState('')
  const [discount, setDiscount] = useState<number | null>(null)
  const [own, setOwn] = useState(false)
  const [address, setAddress] = useState('')
  const [phone, setPhone] = useState('')
  const menu = useApi(channelsApi.menu, { params: { id: appId }, enabled: appId !== '' })
  const send = useAction(channelsApi.typeOrder, {
    refreshes: [channelsApi.queue],
    onDone: ({ order }) => {
      toast('done', t('sent', { code: order.code, number: order.orderNumber ?? '' }))
      onClose()
    },
  })
  const name = (x: { name: string; nameAr: string | null }) => (lang === 'ar' && x.nameAr) || x.name
  const dishes = (menu.data?.items ?? []).filter(
    (i) =>
      !i.leftOut &&
      !i.notAllowed &&
      `${i.name} ${i.nameAr ?? ''}`.toLowerCase().includes(search.trim().toLowerCase()),
  )
  const price = (line: Chosen) =>
    line.dish.priceFils +
    line.dish.options.filter((o) => line.optionIds.includes(o.optionId)).reduce((s, o) => s + o.priceFils, 0)
  const total = lines.reduce((s, l) => s + l.qty * price(l), 0) - (discount ?? 0)

  const add = (dish: AppMenuItem) =>
    setLines((now) => {
      const plain = now.find((l) => l.dish.menuItemId === dish.menuItemId && l.optionIds.length === 0)
      return plain
        ? now.map((l) => (l === plain ? { ...l, qty: l.qty + 1 } : l))
        : [...now, { key: `${dish.menuItemId}-${Date.now()}`, dish, optionIds: [], qty: 1 }]
    })
  const toggle = (key: string, optionId: string) =>
    setLines((now) =>
      now.map((l) => {
        if (l.key !== key) return l
        const group = l.dish.options.find((o) => o.optionId === optionId)
        const others = l.optionIds.filter((id) => id !== optionId)
        if (l.optionIds.includes(optionId)) return { ...l, optionIds: others }
        // One choice of a required group: the new one takes the old one's place.
        const replaced = group?.required
          ? others.filter((id) => l.dish.options.find((o) => o.optionId === id)?.group !== group.group)
          : others
        return { ...l, optionIds: [...replaced, optionId] }
      }),
    )

  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={t('type_order')}
      footer={
        <Button
          size="lg"
          disabled={!code.trim() || lines.length === 0}
          busy={send.isPending}
          onClick={() => {
            localStorage.setItem(REMEMBERED, appId)
            send.mutate(
              {
                body: {
                  appId,
                  code,
                  note,
                  discountFils: discount ?? 0,
                  ownDelivery: own,
                  address: own ? address : '',
                  phone: own ? phone : '',
                  lines: lines.map((l) => ({
                    menuItemId: l.dish.menuItemId,
                    qty: l.qty,
                    optionIds: l.optionIds,
                  })),
                },
              },
              { onError: (e) => toast('error', errorText(e)) },
            )
          }}
        >
          {t('type.send')} · {format.money(Math.max(0, total))}
        </Button>
      }
    >
      <div className="grid gap-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField
            label={t('type.app')}
            value={appId}
            onChange={(e) => {
              setAppId(e.target.value)
              setLines([])
            }}
            options={apps.map((a) => ({ value: a.id, label: a.name }))}
          />
          <TextField
            label={t('type.code')}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            dir="ltr"
            autoFocus
          />
        </div>
        <TextField label={t('type.search')} value={search} onChange={(e) => setSearch(e.target.value)} />
        <div className="grid max-h-56 grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-3">
          {dishes.map((dish) => (
            <Button
              key={dish.menuItemId}
              size="lg"
              variant="secondary"
              className="py-2"
              onClick={() => add(dish)}
            >
              <span className="grid text-base leading-tight">
                {name(dish)}
                <span className="num text-sm text-ink-soft">
                  {dish.soldOut ? t('menu.sold_out') : format.money(dish.priceFils)}
                </span>
              </span>
            </Button>
          ))}
        </div>
        <section aria-label={t('type.chosen')} className="grid gap-2">
          <h3 className="font-semibold">{t('type.chosen')}</h3>
          {lines.length === 0 && <p className="text-ink-soft">{t('type.nothing')}</p>}
          {lines.map((line) => (
            <div key={line.key} className="rounded-control border border-line p-3">
              <div className="flex items-center justify-between gap-3">
                <span>
                  <span className="num font-semibold">{line.qty}×</span> {name(line.dish)}
                </span>
                <span className="flex items-center gap-2">
                  <span className="num">{format.money(line.qty * price(line))}</span>
                  <IconButton
                    size="lg"
                    label={t('type.less', { name: name(line.dish) })}
                    onClick={() =>
                      setLines((now) =>
                        now.flatMap((l) => (l !== line ? [l] : l.qty > 1 ? [{ ...l, qty: l.qty - 1 }] : [])),
                      )
                    }
                  >
                    <Minus className="size-5" aria-hidden />
                  </IconButton>
                </span>
              </div>
              {line.dish.options.length > 0 && (
                <details>
                  <summary className="min-h-9 cursor-pointer py-1 text-sm text-ink-soft">
                    {t('type.more')}
                  </summary>
                  <div className="flex flex-wrap gap-2 pt-1">
                    {line.dish.options.map((o) => (
                      <Button
                        key={o.optionId}
                        size="lg"
                        variant={line.optionIds.includes(o.optionId) ? 'primary' : 'secondary'}
                        aria-pressed={line.optionIds.includes(o.optionId)}
                        onClick={() => toggle(line.key, o.optionId)}
                      >
                        {name(o)}
                      </Button>
                    ))}
                  </div>
                </details>
              )}
            </div>
          ))}
        </section>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label={t('type.note')} value={note} onChange={(e) => setNote(e.target.value)} />
          <MoneyField label={t('type.discount')} value={discount} onChange={setDiscount} />
        </div>
        <CheckboxField label={t('type.own_delivery')} checked={own} onChange={setOwn} />
        {own && (
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField
              label={t('type.address')}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
            />
            <TextField
              label={t('type.phone')}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              dir="ltr"
            />
          </div>
        )}
      </div>
    </Dialog>
  )
}
