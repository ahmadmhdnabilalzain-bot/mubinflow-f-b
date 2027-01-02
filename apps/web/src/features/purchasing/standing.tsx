import { type PurchaseOrder, purchasingApi } from '@mubinflow/contracts'
import { Repeat } from 'lucide-react'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { useSupplierName } from '@/entities/supplier'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, Card, ChipGroup, Dialog, useErrorText, useToast } from '@/shared/ui'

const DAYS = ['0', '1', '2', '3', '4', '5', '6']
const refreshes = [purchasingApi.standingOrders]

/** "Make this again every Monday": one button on an order, and the days to choose. */
export function RepeatButton({ order }: { order: PurchaseOrder }) {
  const t = useT('purchasing')
  const toast = useToast()
  const errorText = useErrorText('purchasing')
  const [open, setOpen] = useState(false)
  const [days, setDays] = useState<string[]>([])
  const repeat = useAction(purchasingApi.repeatOrder, {
    refreshes,
    onDone: () => {
      setOpen(false)
      toast('done', t('common:saved'))
    },
  })
  return (
    <>
      <Button variant="quiet" icon={<Repeat className="size-4" aria-hidden />} onClick={() => setOpen(true)}>
        {t('standing.repeat')}
      </Button>
      {open && (
        <Dialog
          open
          onClose={() => setOpen(false)}
          title={t('standing.repeat')}
          description={t('standing.intro')}
          footer={
            <Button
              busy={repeat.isPending}
              disabled={days.length === 0}
              onClick={() =>
                repeat.mutate({ params: { id: order.id }, body: { weekdays: days.map(Number) } })
              }
            >
              {t('common:save')}
            </Button>
          }
        >
          <div className="grid gap-3">
            {repeat.error && (
              <p role="alert" className="text-danger">
                {errorText(repeat.error)}
              </p>
            )}
            <ChipGroup
              label={t('standing.days')}
              value={days}
              onChange={setDays}
              options={DAYS.map((d) => ({ value: d, label: t(`day.${d}`) }))}
            />
          </div>
        </Dialog>
      )}
    </>
  )
}

/** What is ordered by itself, on which days, with the way to stop it. */
export function StandingOrders() {
  const t = useT('purchasing')
  const name = useLocalName()
  const supplierName = useSupplierName()
  const format = useFormat()
  const { can } = useSession()
  const list = useApi(purchasingApi.standingOrders, { live: ['purchasing'] })
  const stop = useAction(purchasingApi.stopStandingOrder, { refreshes })
  if (!list.data?.length) return null
  return (
    <Card title={t('standing.title')}>
      <ul className="grid gap-3">
        {list.data.map((o) => (
          <li
            key={o.id}
            className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-3"
          >
            <div className="grid gap-1">
              <span className="font-medium">{supplierName(o)}</span>
              <span className="text-sm">
                {o.weekdays.map((d) => t(`day.${d}`)).join(t('standing.comma'))}
              </span>
              <span className="text-sm text-ink-soft">
                {o.lines
                  .map((l) =>
                    t('standing.line', {
                      count: format.number(l.packs / 1_000),
                      pack: l.packName,
                      item: name({ name: l.ingredientName, nameAr: l.ingredientNameAr }),
                    }),
                  )
                  .join(t('standing.comma'))}
              </span>
            </div>
            {can('purchasing.order') && (
              <Button
                variant="secondary"
                busy={stop.isPending}
                onClick={() => stop.mutate({ params: { id: o.id } })}
              >
                {t('standing.stop')}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </Card>
  )
}
