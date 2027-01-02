import { LicenceFile, leavingApi, licenceApi, subscriptionApi } from '@mubinflow/contracts'
import { Download } from 'lucide-react'
import { type ChangeEvent, type FormEvent, useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, Card, ConfirmDialog, QueryView, TextField, useErrorText, useToast } from '@/shared/ui'

export function DataAndLeaving() {
  return (
    <div className="grid gap-6">
      <ExportCard />
      <LicenceCard />
      <Leaving />
    </div>
  )
}

function ExportCard() {
  const t = useT('operator')
  return (
    <Card title={t('data.title')}>
      <div className="grid justify-items-start gap-3">
        <p>{t('data.body')}</p>
        <a
          href="/api/operator/export"
          download
          className="inline-flex min-h-11 items-center gap-2 rounded-control border border-line bg-surface px-4 font-medium hover:bg-sunken"
        >
          <Download className="size-4" aria-hidden />
          {t('data.download')}
        </a>
      </div>
    </Card>
  )
}

/** For a venue with its own computer: how long it goes on without the seller, and a licence file by hand. */
export function LicenceCard() {
  const t = useT('operator')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('operator')
  const [bad, setBad] = useState(false)
  const query = useApi(licenceApi.licence, { live: ['operator'] })
  const load = useAction(licenceApi.importLicence, {
    refreshes: [licenceApi.licence, subscriptionApi.accountState],
    onDone: () => toast('done', t('licence.loaded')),
  })
  const choose = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    const parsed = LicenceFile.safeParse(
      await file
        .text()
        .then(JSON.parse)
        .catch(() => null),
    )
    setBad(!parsed.success)
    if (parsed.success) load.mutate({ body: parsed.data })
  }
  return (
    <QueryView query={query}>
      {(licence) => (
        <Card title={t('licence.title')}>
          <div className="grid gap-3">
            <p>
              {licence.validUntil
                ? t('licence.valid_until', { date: format.date(licence.validUntil) })
                : t('licence.none')}
            </p>
            <p className="text-sm text-ink-soft">
              {t('licence.installation')}{' '}
              <bdi dir="ltr" className="break-all select-all text-ink">
                {licence.installationId}
              </bdi>
            </p>
            {licence.onOwnServer && (
              <label className="grid gap-1.5 text-sm font-medium">
                {t('licence.file')}
                <input
                  type="file"
                  accept="application/json,.json,.licence"
                  onChange={choose}
                  className="font-normal"
                />
              </label>
            )}
            {(bad || load.error) && (
              <p role="alert" className="text-danger">
                {bad ? t('errors.licence_invalid') : errorText(load.error)}
              </p>
            )}
          </div>
        </Card>
      )}
    </QueryView>
  )
}

/** While a dispute or an audit runs, nothing is erased, not even when the account closes. */
function LegalHold({ held }: { held: string | null }) {
  const t = useT('operator')
  const errorText = useErrorText('operator')
  const [reason, setReason] = useState('')
  const save = useAction(leavingApi.holdRecords, {
    refreshes: [leavingApi.closure],
    onDone: () => setReason(''),
  })
  return (
    <Card title={t('hold.title')}>
      <div className="grid justify-items-start gap-3">
        <p className="text-ink-soft">{t('hold.body')}</p>
        {held ? (
          <>
            <p className="font-medium">{t('hold.on', { reason: held })}</p>
            <Button
              variant="secondary"
              busy={save.isPending}
              onClick={() => save.mutate({ body: { reason: null } })}
            >
              {t('hold.end')}
            </Button>
          </>
        ) : (
          <form
            className="grid justify-items-start gap-3"
            onSubmit={(e) => {
              e.preventDefault()
              save.mutate({ body: { reason } })
            }}
          >
            <TextField label={t('hold.why')} value={reason} onChange={(e) => setReason(e.target.value)} />
            <Button
              type="submit"
              variant="secondary"
              disabled={reason.trim().length < 3}
              busy={save.isPending}
            >
              {t('hold.start')}
            </Button>
          </form>
        )}
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
      </div>
    </Card>
  )
}

function Leaving() {
  const t = useT('operator')
  const format = useFormat()
  const errorText = useErrorText('operator')
  const [closeOn, setCloseOn] = useState('')
  const [reason, setReason] = useState('')
  const [asking, setAsking] = useState(false)
  const query = useApi(leavingApi.closure, { live: ['operator'] })
  const refreshes = [leavingApi.closure, subscriptionApi.accountState]
  const leave = useAction(leavingApi.leave, { refreshes, onDone: () => setAsking(false) })
  const stay = useAction(leavingApi.stay, { refreshes })
  return (
    <QueryView query={query}>
      {(data) => {
        const day = closeOn || data.earliest
        const submit = (event: FormEvent) => {
          event.preventDefault()
          setAsking(true)
        }
        return (
          <div className="grid gap-5">
            <LegalHold held={data.legalHold} />
            <Card title={t('leave.title')}>
              {data.closeOn ? (
                <div className="grid justify-items-start gap-3">
                  <p className="font-medium text-danger">
                    {t('leave.planned', { date: format.date(data.closeOn) })}
                  </p>
                  <Button busy={stay.isPending} onClick={() => stay.mutate({})}>
                    {t('leave.stay')}
                  </Button>
                </div>
              ) : (
                <form onSubmit={submit} className="grid gap-4">
                  <p>{t('leave.body')}</p>
                  <p className="text-ink-soft">{t('leave.kept', { years: data.keptYears })}</p>
                  <TextField
                    label={t('leave.day')}
                    type="date"
                    min={data.earliest}
                    value={day}
                    onChange={(e) => setCloseOn(e.target.value)}
                  />
                  <TextField
                    label={t('leave.reason')}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                  <Button type="submit" variant="secondary" className="justify-self-start">
                    {t('leave.start')}
                  </Button>
                </form>
              )}
              {(leave.error ?? stay.error) && (
                <p role="alert" className="mt-3 text-danger">
                  {errorText(leave.error ?? stay.error)}
                </p>
              )}
              <ConfirmDialog
                open={asking}
                onClose={() => setAsking(false)}
                onConfirm={() => leave.mutate({ body: { closeOn: day, reason: reason.trim() || null } })}
                title={t('leave.confirm_title', { date: format.date(day) })}
                body={t('leave.confirm_body')}
                action={t('leave.start')}
                busy={leave.isPending}
              />
            </Card>
          </div>
        )
      }}
    </QueryView>
  )
}
