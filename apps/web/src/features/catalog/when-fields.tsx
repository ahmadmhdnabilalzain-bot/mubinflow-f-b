import { useT } from '@/shared/i18n'
import { sendingDone, sendingKey } from '@/shared/lib/sending-key.ts'
import { TextField } from '@/shared/ui'

/** Empty date: now. With a date and no time: as that day starts. */
export interface When {
  date: string
  time: string
}
export const NOW: When = { date: '', time: '' }

/** The two parts of an edit that say when it is to happen. */
export const whenBody = (when: When) => ({
  onDate: when.date || null,
  atTime: when.date && when.time ? when.time : null,
})

const SENDING = 'planned-change'

/** A change that waits carries a number, so that sending it again after a lost answer plans it once. */
export const onceOnly = <T extends { onDate: string | null }>(body: T) =>
  body.onDate ? { ...body, requestId: sendingKey(SENDING, body) } : body
export const plannedArrived = () => sendingDone(SENDING)

export function WhenFields({ value, onChange }: { value: When; onChange: (when: When) => void }) {
  const t = useT('catalog')
  return (
    <div className="grid grid-cols-2 gap-3">
      <TextField
        label={t('several.on_date')}
        hint={t('several.on_date_hint')}
        type="date"
        dir="ltr"
        value={value.date}
        onChange={(e) => onChange({ ...value, date: e.target.value })}
      />
      <TextField
        label={t('several.at_time')}
        type="time"
        dir="ltr"
        value={value.time}
        disabled={!value.date}
        onChange={(e) => onChange({ ...value, time: e.target.value })}
      />
    </div>
  )
}
