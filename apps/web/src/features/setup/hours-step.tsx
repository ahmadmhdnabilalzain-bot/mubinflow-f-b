import { guestOrderingApi, reservationsApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, TextField, useErrorText, useToast } from '@/shared/ui'

/** The last party can be booked this long before closing. */
const LAST_BOOKING_MINUTES = 60

const earlier = (time: string, minutes: number) => {
  const [h = 0, m = 0] = time.split(':').map(Number)
  const at = (h * 60 + m - minutes + 24 * 60) % (24 * 60)
  return `${String(Math.floor(at / 60)).padStart(2, '0')}:${String(at % 60).padStart(2, '0')}`
}

/** One question, used by table booking and the online shop alike. Either can be fine-tuned on its own page. */
export function HoursStep({ onSaved }: { onSaved: () => void }) {
  const t = useT('setup')
  const toast = useToast()
  const errorText = useErrorText('setup')
  const { can } = useSession()
  const booking = can('reservations.settings')
  const shopping = can('ordering.setup')
  const rules = useApi(reservationsApi.getRules, { enabled: booking })
  const shop = useApi(guestOrderingApi.getShop, { enabled: shopping })
  const [from, setFrom] = useState('12:00')
  const [to, setTo] = useState('23:00')
  const saveRules = useAction(reservationsApi.saveRules, { refreshes: [reservationsApi.getRules] })
  const saveShop = useAction(guestOrderingApi.saveShop, { refreshes: [guestOrderingApi.getShop] })

  const save = async () => {
    try {
      if (rules.data) {
        const all = { name: 'All day', nameAr: 'طوال اليوم', days: [], stayMinutes: null }
        await saveRules.mutateAsync({
          body: { ...rules.data, periods: [{ ...all, from, to: earlier(to, LAST_BOOKING_MINUTES) }] },
        })
      }
      if (shop.data) {
        const { paused: _, busy: __, url: ___, ...settings } = shop.data
        await saveShop.mutateAsync({ body: { ...settings, openFrom: from, openTo: to } })
      }
      toast('done', t('common:saved'))
      onSaved()
    } catch (error) {
      toast('error', errorText(error))
    }
  }

  if (!booking && !shopping) return <p>{t('ask_owner')}</p>
  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <TextField
        className="w-36"
        type="time"
        label={t('hours.from')}
        value={from}
        onChange={(e) => setFrom(e.target.value)}
      />
      <TextField
        className="w-36"
        type="time"
        label={t('hours.to')}
        value={to}
        onChange={(e) => setTo(e.target.value)}
      />
      <Button
        type="submit"
        busy={saveRules.isPending || saveShop.isPending}
        disabled={!from || !to || (booking && !rules.data) || (shopping && !shop.data)}
      >
        {t('common:save')}
      </Button>
    </form>
  )
}
