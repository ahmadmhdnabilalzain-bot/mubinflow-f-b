import { Assistant } from '@/features/integrations/assistant.tsx'
import { Keys } from '@/features/integrations/keys.tsx'
import { Webhooks } from '@/features/integrations/webhooks.tsx'
import { useT } from '@/shared/i18n'
import { PageHeader } from '@/shared/ui'

export default function IntegrationsPage() {
  const t = useT('integrations')
  return (
    <>
      <PageHeader title={t('title')} intro={t('intro')} />
      <div className="grid gap-5 lg:max-w-3xl">
        <Keys />
        <Assistant />
        <Webhooks />
        <p className="text-sm text-ink-soft">
          {t('docs')}{' '}
          <a className="underline" href="/api/v1/openapi.json" target="_blank" rel="noreferrer">
            <bdi dir="ltr">/api/v1/openapi.json</bdi>
          </a>
        </p>
      </div>
    </>
  )
}
