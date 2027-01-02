import { useT } from '@/shared/i18n'
import { Button, useToast } from '@/shared/ui'

/** A key or secret, shown the one time it can be. */
export function SecretOnce({ label, value, onDone }: { label: string; value: string; onDone: () => void }) {
  const t = useT('integrations')
  const toast = useToast()
  const copy = () =>
    navigator.clipboard?.writeText(value).then(
      () => toast('done', t('copied')),
      () => {},
    )
  return (
    <div role="status" className="grid gap-2 rounded-card border border-line bg-sunken p-4">
      <p className="font-semibold">{label}</p>
      <p className="text-sm text-ink-soft">{t('once')}</p>
      <code dir="ltr" className="break-all text-sm">
        {value}
      </code>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={copy}>
          {t('copy')}
        </Button>
        <Button variant="quiet" onClick={onDone}>
          {t('saved_it')}
        </Button>
      </div>
    </div>
  )
}
