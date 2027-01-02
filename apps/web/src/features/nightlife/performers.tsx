import { type EventDetail, nightlifeApi, PerformerInput } from '@mubinflow/contracts'
import { useAction } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useZodForm } from '@/shared/lib/form'
import { Button, Card, IconButton, TextField, useErrorText, useToast } from '@/shared/ui'

const EMPTY = { name: '', nameAr: '', passport: '', nationality: '', profession: '' }

/** Who performs on the night, as the event permit asks for them. */
export function Performers({ detail, manage }: { detail: EventDetail; manage: boolean }) {
  const t = useT('nightlife')
  const localName = useLocalName()
  const errorText = useErrorText('nightlife')
  const toast = useToast()
  const { event, performers } = detail
  const form = useZodForm(PerformerInput, 'nightlife', EMPTY)
  const add = useAction(nightlifeApi.addPerformer, {
    refreshes: [nightlifeApi.event],
    onDone: () => form.reset(),
  })
  const remove = useAction(nightlifeApi.removePerformer, { refreshes: [nightlifeApi.event] })
  return (
    <Card title={t('performers.title')} className="mb-5">
      {detail.performersNeeded && performers.length === 0 && (
        <p className="mb-3 text-warn">{t('performers.needed')}</p>
      )}
      <ul className="grid gap-2">
        {performers.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {[
                localName(p),
                p.profession,
                p.nationality,
                p.passportEnd && t('performers.passport_end', { end: p.passportEnd }),
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
            {manage && (
              <IconButton
                size="sm"
                label={t('performers.remove', { name: localName(p) })}
                onClick={() =>
                  remove.mutate(
                    { params: { id: event.id, performerId: p.id } },
                    { onError: (e) => toast('error', errorText(e)) },
                  )
                }
              >
                ×
              </IconButton>
            )}
          </li>
        ))}
      </ul>
      {manage && (
        <form
          className="mt-3 grid gap-3 sm:grid-cols-2 print:hidden"
          onSubmit={form.handleSubmit((body) => add.mutate({ params: { id: event.id }, body }))}
        >
          <TextField label={t('performers.name')} {...form.register('name')} />
          <TextField label={t('performers.name_ar')} dir="rtl" {...form.register('nameAr')} />
          <TextField label={t('performers.passport')} dir="ltr" {...form.register('passport')} />
          <TextField label={t('performers.nationality')} {...form.register('nationality')} />
          <TextField label={t('performers.profession')} {...form.register('profession')} />
          {add.error && (
            <p role="alert" className="text-danger sm:col-span-2">
              {errorText(add.error)}
            </p>
          )}
          <div className="sm:col-span-2">
            <Button type="submit" variant="secondary" busy={add.isPending}>
              {t('performers.add')}
            </Button>
          </div>
        </form>
      )}
    </Card>
  )
}
