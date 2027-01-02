import { useFormat } from '../i18n/format.ts'
import { useT } from '../i18n/index.tsx'
import { Button } from './button.tsx'

interface Refusal {
  code: string
  details: Record<string, unknown>
}

/** The server found an equal record this screen never heard about: is this another one, or the same? */
export function SavedLately({
  error,
  busy,
  onAnother,
  onSame,
}: {
  error: Refusal | null
  busy: boolean
  onAnother: () => void
  /** Given the key of the record that was found. */
  onSame: (key: string) => void
}) {
  const t = useT('common')
  const format = useFormat()
  if (error?.code !== 'saved_lately') return null
  const { at, by, key } = error.details
  return (
    <div role="alert" className="grid gap-2 rounded-card border border-warn bg-warn-soft p-3">
      <p className="font-medium">
        {t('saved_lately', { time: format.dateTime(String(at)), by: String(by ?? '') })}
      </p>
      <Button size="lg" variant="secondary" busy={busy} onClick={onAnother}>
        {t('saved_lately_another')}
      </Button>
      <Button size="lg" variant="secondary" onClick={() => onSame(String(key))}>
        {t('saved_lately_same')}
      </Button>
    </div>
  )
}
