import { DEMO_PASSWORD, demosApi } from '@mubinflow/contracts'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Badge, Button, Card, PageHeader, QueryView, useErrorText, useToast } from '@/shared/ui'

export default function DemosPage() {
  const t = useT('operator')
  const toast = useToast()
  const errorText = useErrorText('operator')
  // Asked again every few seconds: a demo takes minutes to make.
  const demos = useApi(demosApi.demos, { every: 5_000 })
  const make = useAction(demosApi.makeDemo, { refreshes: [demosApi.demos] })
  return (
    <>
      <PageHeader title={t('demos.title')} intro={t('demos.intro')} />
      <QueryView query={demos}>
        {(data) => (
          <div className="grid max-w-3xl gap-4">
            {!data.allowed && <p className="text-warn">{t('demos.not_here')}</p>}
            {data.failed && (
              <p className="text-danger" role="alert">
                {t('demos.failed', { kind: t(`demos.kind.${data.failed}`) })}
              </p>
            )}
            <Card>
              <ul className="grid gap-3">
                {data.venues.map((venue) => (
                  <li key={venue.kind} className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold">{t(`demos.kind.${venue.kind}`)}</p>
                      {venue.made && (
                        <p className="text-sm text-ink-soft" dir="ltr">
                          {venue.email} · {DEMO_PASSWORD}
                        </p>
                      )}
                    </div>
                    {venue.made ? (
                      <Badge tone="good">{t('demos.made')}</Badge>
                    ) : data.making === venue.kind ? (
                      <span role="status">{t('demos.making')}</span>
                    ) : (
                      <Button
                        variant="secondary"
                        disabled={!data.allowed || data.making !== null}
                        onClick={() =>
                          make.mutate(
                            { body: { kind: venue.kind } },
                            { onError: (e) => toast('error', errorText(e)) },
                          )
                        }
                      >
                        {t('demos.make')}
                        <span className="sr-only"> {t(`demos.kind.${venue.kind}`)}</span>
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          </div>
        )}
      </QueryView>
    </>
  )
}
