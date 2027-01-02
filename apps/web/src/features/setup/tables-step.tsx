import { floorApi, orderingApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { useState } from 'react'
import { useSendingKey } from '@/features/floor/sending-key.ts'
import { useAction } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, LinkButton, TextField, useErrorText, useToast } from '@/shared/ui'

const howMany = (text: string) => Math.min(100, Math.max(0, Math.trunc(Number(text)) || 0))

/** Two numbers are enough to start: the plan of the room can be drawn later. */
export function TablesStep({ count, refresh }: { count: number; refresh: () => void }) {
  const t = useT('setup')
  const toast = useToast()
  const errorText = useErrorText('setup')
  const [inside, setInside] = useState('10')
  const [outside, setOutside] = useState('0')
  const make = useAction(floorApi.quickSetup, { refreshes: [floorApi.listTables], onDone: refresh })
  const areas = [
    { name: 'Inside', nameAr: 'الداخل', count: howMany(inside), seats: 4 },
    { name: 'Outside', nameAr: 'الخارج', count: howMany(outside), seats: 4, outdoor: true },
  ].filter((a) => a.count > 0)
  const sendingKey = useSendingKey(areas)

  if (count > 0) {
    return (
      <div className="flex flex-wrap gap-2">
        <LinkButton to="/floor" variant="secondary">
          {t('tables.plan')}
        </LinkButton>
        <LinkButton to="/print/table-cards" variant="secondary">
          {t('tables.cards')}
        </LinkButton>
      </div>
    )
  }
  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        make.mutate({ body: { areas, sendingKey } }, { onError: (err) => toast('error', errorText(err)) })
      }}
    >
      <TextField
        className="w-40"
        label={t('tables.inside')}
        inputMode="numeric"
        dir="ltr"
        value={inside}
        onChange={(e) => setInside(e.target.value)}
      />
      <TextField
        className="w-40"
        label={t('tables.outside')}
        inputMode="numeric"
        dir="ltr"
        value={outside}
        onChange={(e) => setOutside(e.target.value)}
      />
      <Button type="submit" busy={make.isPending} disabled={areas.length === 0}>
        {t('tables.make')}
      </Button>
    </form>
  )
}

/** One screen for everything, or the kitchen and the bar apart. */
export function KitchenStep({
  count,
  refresh,
  onOneScreen,
}: {
  count: number
  refresh: () => void
  onOneScreen: () => void
}) {
  const t = useT('setup')
  const toast = useToast()
  const errorText = useErrorText('setup')
  const save = useAction(orderingApi.saveStation, { refreshes: [orderingApi.stations] })
  const split = async () => {
    try {
      const station = { printer: null, backupPrinter: null }
      await save.mutateAsync({
        params: { id: newId() },
        body: { ...station, name: 'Kitchen', nameAr: 'المطبخ', areas: ['kitchen'] },
      })
      await save.mutateAsync({
        params: { id: newId() },
        body: { ...station, name: 'Bar', nameAr: 'البار', areas: ['bar'] },
      })
      refresh()
    } catch (error) {
      toast('error', errorText(error))
    }
  }
  return (
    <div className="flex flex-wrap gap-2">
      {count === 0 && (
        <>
          <Button onClick={onOneScreen}>{t('kitchen.one')}</Button>
          <Button variant="secondary" busy={save.isPending} onClick={() => void split()}>
            {t('kitchen.split')}
          </Button>
        </>
      )}
      <LinkButton to="/settings/kitchen-stations" variant="secondary">
        {t('kitchen.change')}
      </LinkButton>
    </div>
  )
}
