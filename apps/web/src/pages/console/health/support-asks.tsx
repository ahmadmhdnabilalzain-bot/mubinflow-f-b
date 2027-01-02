import { upkeepApi } from '@mubinflow/contracts'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, Card, useErrorText, useToast } from '@/shared/ui'

/** What support, looking at this account, may ask the venue to allow. Nobody else sees this. */
export function SupportAsks() {
  const t = useT('upkeep')
  const toast = useToast()
  const errorText = useErrorText('upkeep')
  const help = useApi(upkeepApi.helpTargets)
  const ask = useAction(upkeepApi.askHelp, { onDone: () => toast('done', t('help.asked')) })
  if (!help.data?.asSupport) return null
  return (
    <Card title={t('help.support_title')}>
      <p className="mb-3 text-ink-soft">{t('help.support_body')}</p>
      <ul className="grid gap-2">
        {help.data.targets.map((target) => (
          <li
            key={`${target.kind}-${target.id}`}
            className="flex flex-wrap items-center justify-between gap-2"
          >
            <span>{t(`help.do.${target.kind}`, { name: target.name })}</span>
            <Button
              variant="secondary"
              size="sm"
              aria-label={`${t('help.send')}: ${t(`help.do.${target.kind}`, { name: target.name })}`}
              onClick={() =>
                ask.mutate(
                  { body: { kind: target.kind, targetId: target.id } },
                  { onError: (e) => toast('error', errorText(e)) },
                )
              }
            >
              {t('help.send')}
            </Button>
          </li>
        ))}
      </ul>
    </Card>
  )
}
