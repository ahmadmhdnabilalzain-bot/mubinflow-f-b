import { nightlifeApi, orderingApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { useAction } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, Dialog, TextField, useErrorText, useToast } from '@/shared/ui'

/** Ties a guest's wristband to their tab or table, so the ID the door saw is not asked for again. */
export function WristbandButton({ orderId }: { orderId: string }) {
  const t = useT('nightlife')
  const toast = useToast()
  const errorText = useErrorText('nightlife')
  const [asking, setAsking] = useState(false)
  const [wristband, setWristband] = useState('')
  const link = useAction(nightlifeApi.linkWristband, {
    refreshes: [orderingApi.order],
    onDone: (r) => {
      toast(
        r.checkedBy ? 'done' : 'error',
        r.checkedBy ? t('wristband.carried', { name: r.checkedBy }) : t('wristband.not_seen'),
      )
      setAsking(false)
    },
  })
  return (
    <>
      <Button size="lg" variant="secondary" onClick={() => setAsking(true)}>
        {t('wristband.link')}
      </Button>
      {asking && (
        <Dialog
          open
          onClose={() => setAsking(false)}
          title={t('wristband.link')}
          footer={
            <Button
              size="lg"
              disabled={!wristband.trim()}
              busy={link.isPending}
              onClick={() =>
                link.mutate(
                  { params: { id: orderId }, body: { wristband: wristband.trim() } },
                  { onError: (e) => toast('error', errorText(e)) },
                )
              }
            >
              {t('wristband.link')}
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
      )}
    </>
  )
}
