import { identityApi } from '@mubinflow/contracts'
import { type FormEvent, useState } from 'react'
import { renderSVG } from 'uqr'
import { useSession } from '@/entities/session'
import { AlertsSettings } from '@/features/notices/alerts-settings'
import { useAction } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, Card, PageHeader, TextField, useErrorText, useToast } from '@/shared/ui'

export default function AccountPage() {
  const t = useT('identity')
  return (
    <>
      <PageHeader title={t('account.title')} />
      <div className="grid gap-4">
        <Card title={t('account.two_step')} className="max-w-xl">
          <TwoStep />
        </Card>
        <AlertsSettings />
      </div>
    </>
  )
}

function TwoStep() {
  const t = useT('identity')
  const { me } = useSession()
  const toast = useToast()
  const errorText = useErrorText('identity')
  const [code, setCode] = useState('')
  const [currentCode, setCurrentCode] = useState('')
  const start = useAction(identityApi.startTwoStep)
  const confirm = useAction(identityApi.confirmTwoStep, {
    refreshes: [identityApi.me],
    onDone: () => {
      toast('done', t('account.two_step_done'))
      start.reset()
    },
  })
  // Already on: the server says so, and the field for the old phone appears.
  const replacing = currentCode !== '' || confirm.error?.code === 'current_code_needed'
  if (!start.data) {
    return (
      <div className="grid justify-items-start gap-4">
        {me.twoStep === 'required' && (
          <p role="alert" className="font-semibold">
            {t('account.two_step_required')}
          </p>
        )}
        <p>{t('account.two_step_body')}</p>
        <Button busy={start.isPending} onClick={() => start.mutate({})}>
          {t('account.two_step_start')}
        </Button>
      </div>
    )
  }
  const { secret, uri } = start.data
  const submit = (event: FormEvent) => {
    event.preventDefault()
    confirm.mutate({ body: { secret, code, ...(currentCode ? { currentCode } : {}) } })
  }
  return (
    <form onSubmit={submit} className="grid gap-4">
      <p>{t('account.two_step_scan')}</p>
      <img
        src={`data:image/svg+xml,${encodeURIComponent(renderSVG(uri))}`}
        alt=""
        className="size-48 rounded bg-white"
      />
      <p className="text-sm text-ink-soft">
        {t('account.two_step_key')}:{' '}
        <code dir="ltr" className="text-ink select-all">
          {secret}
        </code>
      </p>
      <TextField
        label={t('login.code')}
        inputMode="numeric"
        dir="ltr"
        maxLength={6}
        value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
        error={confirm.error ? errorText(confirm.error) : undefined}
      />
      {replacing && (
        <TextField
          label={t('account.two_step_current')}
          inputMode="numeric"
          dir="ltr"
          maxLength={6}
          value={currentCode}
          onChange={(e) => setCurrentCode(e.target.value.replace(/\D/g, ''))}
        />
      )}
      <Button type="submit" busy={confirm.isPending} disabled={code.length !== 6}>
        {t('common:confirm')}
      </Button>
    </form>
  )
}
