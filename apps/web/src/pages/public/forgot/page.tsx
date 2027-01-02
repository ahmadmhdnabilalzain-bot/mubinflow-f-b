import { identityApi } from '@mubinflow/contracts'
import { type FormEvent, useState } from 'react'
import { Link } from 'react-router'
import { useAction } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, TextField, useErrorText } from '@/shared/ui'

/** Getting back in: a link by email, or a recovery code where nothing can be sent. */
export default function ForgotPage() {
  const t = useT('identity')
  const errorText = useErrorText('identity')
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const ask = useAction(identityApi.requestPasswordReset)
  const recover = useAction(identityApi.recover)
  const askForLink = (event: FormEvent) => {
    event.preventDefault()
    ask.mutate({ body: { email } })
  }
  const byCode = (event: FormEvent) => {
    event.preventDefault()
    recover.mutate({ body: { email, recoveryCode: code, password } })
  }
  return (
    <>
      <h1 className="mb-2 text-2xl font-semibold tracking-tight">{t('forgot.title')}</h1>
      <form onSubmit={askForLink} className="grid gap-4">
        <TextField
          label={t('login.email')}
          type="email"
          autoComplete="username"
          dir="ltr"
          required
          value={email}
          onChange={(e) => {
            setEmail(e.target.value)
            ask.reset()
          }}
        />
        {ask.data && (
          <p role="status" className="rounded-card border border-line bg-surface p-3">
            {t(ask.data.channel === 'email' ? 'forgot.sent' : 'forgot.no_email')}
          </p>
        )}
        {ask.error && (
          <p role="alert" className="text-danger">
            {errorText(ask.error)}
          </p>
        )}
        <Button type="submit" busy={ask.isPending}>
          {t('forgot.send')}
        </Button>
      </form>
      <form onSubmit={byCode} className="mt-8 grid gap-4 border-t border-line pt-6">
        <h2 className="text-lg font-semibold">{t('forgot.code_title')}</h2>
        <p className="text-ink-soft">{t('forgot.code_body')}</p>
        <TextField
          label={t('forgot.code')}
          dir="ltr"
          autoComplete="off"
          required
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
        <TextField
          label={t('forgot.new_password')}
          type="password"
          autoComplete="new-password"
          dir="ltr"
          required
          minLength={10}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {recover.data && (
          <p role="status" className="font-medium">
            {t('forgot.done')}
          </p>
        )}
        {recover.error && (
          <p role="alert" className="text-danger">
            {errorText(recover.error)}
          </p>
        )}
        <Button type="submit" variant="secondary" busy={recover.isPending} disabled={!email}>
          {t('forgot.use_code')}
        </Button>
      </form>
      <p className="mt-6">
        <Link to="/login" className="font-medium text-brand underline underline-offset-4">
          {t('forgot.back')}
        </Link>
      </p>
    </>
  )
}
