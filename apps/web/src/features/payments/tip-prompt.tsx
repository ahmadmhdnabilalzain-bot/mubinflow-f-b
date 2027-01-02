import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import ar from '@/shared/i18n/locales/payments/ar.json'
import en from '@/shared/i18n/locales/payments/en.json'
import { Button, Dialog } from '@/shared/ui'

const PERCENTS = [10, 15, 20]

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
          {PERCENTS.map((percent) => {
            // To the nearest quarter dirham, so that it can also be handed over in coins.
            const tip = Math.round((billFils * percent) / 100 / 25) * 25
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
