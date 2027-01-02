import { identityApi, syncApi } from '@mubinflow/contracts'
import { useQueryClient } from '@tanstack/react-query'
import { type FormEvent, useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router'
import { heldAfterSignIn, rememberDevice, screenAfterEmailSignIn } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, SelectField, TextField, useErrorText } from '@/shared/ui'

export default function LoginPage() {
  const t = useT('identity')
  const errorText = useErrorText('identity')
  const navigate = useNavigate()
  const client = useQueryClient()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [companyId, setCompanyId] = useState('')
  const [companies, setCompanies] = useState<{ id: string; name: string }[]>([])
  const [needsCode, setNeedsCode] = useState(false)
  const login = useAction(identityApi.login, {
    onDone: (result) => {
      if (result.next === 'choose_company') {
        setCompanies(result.companies)
        setCompanyId(result.companies[0]?.id ?? '')
      } else if (result.next === 'code') setNeedsCode(true)
      else {
        rememberDevice(null)
        // Nobody else's answers are kept from before this sign-in.
        client.clear()
        void heldAfterSignIn().then((held) => navigate(screenAfterEmailSignIn(held)))
      }
    },
  })
  const server = useApi(syncApi.link)
  const submit = (event: FormEvent) => {
    event.preventDefault()
    login.mutate({
      body: { email, password, ...(code ? { code } : {}), ...(companyId ? { companyId } : {}) },
    })
  }
  // A new computer in the venue: nobody can sign in before it knows the company.
  if (server.data?.canLink || server.data?.state === 'copying') return <Navigate to="/connect" replace />
  return (
    <>
      <h1 className="mb-6 text-2xl font-semibold tracking-tight">{t('login.title')}</h1>
      <form onSubmit={submit} className="grid gap-4">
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
        {companies.length > 0 && (
          <SelectField
            label={t('login.company')}
            value={companyId}
            onChange={(e) => setCompanyId(e.target.value)}
            options={companies.map((c) => ({ value: c.id, label: c.name }))}
          />
        )}
        {needsCode && (
          <TextField
            label={t('login.code')}
            hint={t('login.code_hint')}
            autoComplete="one-time-code"
            dir="ltr"
            autoFocus
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
        )}
        {login.error && (
          <p role="alert" className="text-danger">
            {errorText(login.error)}
          </p>
        )}
        <Button type="submit" busy={login.isPending}>
          {t('login.submit')}
        </Button>
      </form>
      <p className="mt-4">
        <Link to="/forgot-password" className="font-medium text-brand underline underline-offset-4">
          {t('login.forgot')}
        </Link>
      </p>
      {!server.data?.isVenueServer && (
        <p className="mt-8 text-ink-soft">
          {t('login.new')}{' '}
          <Link to="/sign-up" className="font-medium text-brand underline underline-offset-4">
            {t('login.create')}
          </Link>
        </p>
      )}
      <p className="mt-3">
        <Link to="/device" className="font-medium text-brand underline underline-offset-4">
          {t('login.device')}
        </Link>
      </p>
    </>
  )
}
