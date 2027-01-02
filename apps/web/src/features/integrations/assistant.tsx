import { useT } from '@/shared/i18n'
import { Card } from '@/shared/ui'

/** How a restaurant's own AI assistant connects: the address, and a key that only reads. */
export function Assistant() {
  const t = useT('integrations')
  return (
    <Card title={t('assistant.title')}>
      <div className="grid gap-3">
        <p>{t('assistant.intro')}</p>
        <ol className="grid list-decimal gap-1 ps-5">
          <li>{t('assistant.step_key')}</li>
          <li>{t('assistant.step_address')}</li>
          <li>{t('assistant.step_ask')}</li>
        </ol>
        <p className="text-sm font-medium">{t('assistant.address')}</p>
        <code dir="ltr" className="break-all rounded-card border border-line p-3">
          {`${window.location.origin}/api/mcp`}
        </code>
        <p className="text-sm text-ink-soft">{t('assistant.limits')}</p>
      </div>
    </Card>
  )
}
