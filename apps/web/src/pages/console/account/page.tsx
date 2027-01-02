import { identityApi } from '@mubinflow/contracts'
import { type FormEvent, useState } from 'react'
import { renderSVG } from 'uqr'
import { useSession } from '@/entities/session'
import { MyAssistantCard } from '@/features/inbox/my-assistant'
import { AlertsSettings } from '@/features/notices/alerts-settings'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, Card, PageHeader, TextField, useErrorText, useToast } from '@/shared/ui'

export default function AccountPage() {
  const t = useT('identity')
  return (
    <>
      <PageHeader title={t('account.title')} />
      <div className="grid justify-items-start gap-4">
        <Card title={t('account.two_step')} className="w-full max-w-xl">
          <TwoStep />
        </Card>
        <Card title={t('account.recovery')} className="w-full max-w-xl">
          <Recovery />
        </Card>
        <AlertsSettings />
        <MyAssistantCard />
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
    refreshes: [identityApi.recoveryStatus, identityApi.me],
    onDone: () => {
      toast('done', t('account.two_step_done'))
      start.reset()
    },
  })
  if (confirm.data) return <Codes codes={confirm.data.recoveryCodes} />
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

/** Codes for the day the phone or the password is gone. Shown once. */
function Codes({ codes }: { codes: string[] }) {
  const t = useT('identity')
  return (
    <div className="grid gap-3" role="status">
      <p className="font-medium">{t('account.codes_keep')}</p>
      <ul className="grid grid-cols-2 gap-1 font-mono text-lg" dir="ltr" data-testid="recovery-codes">
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <Button variant="secondary" className="justify-self-start" onClick={() => window.print()}>
        {t('common:print')}
      </Button>
    </div>
  )
}

function Recovery() {
  const t = useT('identity')
  const errorText = useErrorText('identity')
  const [password, setPassword] = useState('')
  const status = useApi(identityApi.recoveryStatus)
  const make = useAction(identityApi.newRecoveryCodes, { refreshes: [identityApi.recoveryStatus] })
  if (make.data) return <Codes codes={make.data.codes} />
  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault()
        make.mutate({ body: { password } })
      }}
    >
      <p>{t('account.recovery_body')}</p>
      {status.data && <p className="text-ink-soft">{t('account.codes_left', { count: status.data.left })}</p>}
      <TextField
        label={t('login.password')}
        type="password"
        autoComplete="current-password"
        dir="ltr"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        error={make.error ? errorText(make.error) : undefined}
      />
      <Button type="submit" className="justify-self-start" busy={make.isPending} disabled={!password}>
        {t('account.codes_make')}
      </Button>
    </form>
  )
}
