import { devicesApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { useEffect, useState } from 'react'
import { useSession } from '@/entities/session'
import { useCustomerDisplay } from '@/features/devices/customer-display.ts'
import { TIP_PERCENTS, tipOf } from '@/features/devices/tip.ts'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import ar from '@/shared/i18n/locales/payments/ar.json'
import en from '@/shared/i18n/locales/payments/en.json'
import { Button, Dialog } from '@/shared/ui'

/**
 * The till or the waiter's phone turned to the guest: one kind question in both languages, and "no thank you" as easy
 * to press as the rest.
 */
export function TipPrompt({
  billFils,
  onChoose,
  onClose,
}: {
  billFils: number
  onChoose: (tipFils: number) => void
  onClose: () => void
}) {
  const t = useT('payments')
  const format = useFormat()
  // The same question on the guest's own screen, where the till has one: whichever is answered first counts.
  const device = useSession().me.device
  const till = device?.kind === 'till' ? device.id : null
  // The screen still holds the last guest's answer until this question reaches it.
  const [ask] = useState(newId)
  useCustomerDisplay({ mode: 'tip', lines: [], totalFils: billFils, ask })
  const screen = useApi(devicesApi.display, {
    params: { till: till ?? '' },
    enabled: till !== null,
    live: ['display'],
    every: 1_500,
  })
  const answer = screen.data?.mode === 'tip' && screen.data.ask === ask ? screen.data.tipFils : undefined
  useEffect(() => {
    if (answer === undefined) return
    onChoose(answer)
    onClose()
  }, [answer, onChoose, onClose])
  const choose = (tipFils: number) => {
    onChoose(tipFils)
    onClose()
  }
  return (
    <Dialog open onClose={onClose} title={t('tip_prompt.title')}>
      <div className="grid gap-3 text-center">
        <p lang="en" dir="ltr" className="text-xl">
          {en['tip_prompt.question']}
        </p>
        <p lang="ar" dir="rtl" className="text-xl">
          {ar['tip_prompt.question']}
        </p>
        <div className="grid grid-cols-3 gap-2">
          {TIP_PERCENTS.map((percent) => {
            const tip = tipOf(billFils, percent)
            return (
              <Button key={percent} size="lg" variant="secondary" onClick={() => choose(tip)}>
                <span dir="ltr">
                  {percent}% · <span className="num">{format.amount(tip)}</span>
                </span>
              </Button>
            )
          })}
        </div>
        <Button size="lg" variant="secondary" onClick={() => choose(0)}>
          <span lang="en">{en['tip_prompt.no']}</span> · <span lang="ar">{ar['tip_prompt.no']}</span>
        </Button>
      </div>
    </Dialog>
  )
}
