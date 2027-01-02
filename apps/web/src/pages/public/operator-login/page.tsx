import { operatorAuthApi } from '@mubinflow/contracts'
import { type FormEvent, useState } from 'react'
import { useNavigate } from 'react-router'
import { renderSVG } from 'uqr'
import { useAction } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, TextField, useErrorText } from '@/shared/ui'

export default function OperatorLoginPage() {
  const t = useT('operator')
  const errorText = useErrorText('operator')
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [needsCode, setNeedsCode] = useState(false)
  const [enrol, setEnrol] = useState<{ secret: string; uri: string } | null>(null)
  const done = () => navigate('/operator')
  const login = useAction(operatorAuthApi.operatorLogin, {
    onDone: (result) => {
      if (result.next === 'code') setNeedsCode(true)
      else if (result.next === 'enrol') setEnrol(result)
      else done()
    },
  })
  const confirm = useAction(operatorAuthApi.operatorEnrol, { onDone: done })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (enrol) confirm.mutate({ body: { email, password, secret: enrol.secret, code } })
    else login.mutate({ body: { email, password, ...(code ? { code } : {}) } })
  }
  const error = confirm.error ?? login.error
  const codeField = (
    <TextField
      label={t('login.code')}
      hint={t('login.code_hint')}
      inputMode="numeric"
      autoComplete="one-time-code"
      dir="ltr"
      maxLength={6}
      autoFocus
      value={code}
      onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
    />
  )
  return (
    <>
      <h1 className="mb-2 text-2xl font-semibold tracking-tight">{t('login.title')}</h1>
      <p className="mb-6 text-ink-soft">{t('login.intro')}</p>
      <form onSubmit={submit} className="grid gap-4">
        {enrol ? (
          <>
            <p>{t('login.enrol')}</p>
            <img
              src={`data:image/svg+xml,${encodeURIComponent(renderSVG(enrol.uri))}`}
              alt=""
              className="size-48 justify-self-center rounded bg-white"
            />
            <p className="text-sm text-ink-soft">
              {t('login.key')}{' '}
              <code dir="ltr" data-testid="totp-secret" className="break-all text-ink select-all">
                {enrol.secret}
              </code>
            </p>
            {codeField}
          </>
        ) : (
          <>
            <TextField
              label={t('login.email')}
              type="email"
              autoComplete="username"
              dir="ltr"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <TextField
              label={t('login.password')}
              type="password"
              autoComplete="current-password"
              dir="ltr"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            {needsCode && codeField}
          </>
        )}
        {error && (
          <p role="alert" className="text-danger">
            {errorText(error)}
          </p>
        )}
        <Button type="submit" busy={login.isPending || confirm.isPending}>
          {t('login.submit')}
        </Button>
      </form>
    </>
  )
}
