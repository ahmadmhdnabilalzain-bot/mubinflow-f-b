import { identityApi } from '@mubinflow/contracts'
import { type FormEvent, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useAction } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, TextField, useErrorText } from '@/shared/ui'

/** The page the emailed link opens. */
export default function ResetPage() {
  const t = useT('identity')
  const errorText = useErrorText('identity')
  const [query] = useSearchParams()
  const [password, setPassword] = useState('')
  const reset = useAction(identityApi.resetPassword)
  const submit = (event: FormEvent) => {
    event.preventDefault()
    reset.mutate({ body: { token: query.get('token') ?? '', password } })
  }
  return (
    <>
      <h1 className="mb-6 text-2xl font-semibold tracking-tight">{t('reset.title')}</h1>
      {reset.data ? (
        <p role="status" className="mb-4 font-medium">
          {t('forgot.done')}
        </p>
      ) : (
        <form onSubmit={submit} className="grid gap-4">
          <TextField
            label={t('forgot.new_password')}
            hint={t('reset.hint')}
            type="password"
            autoComplete="new-password"
            dir="ltr"
            required
            minLength={10}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {reset.error && (
            <p role="alert" className="text-danger">
              {errorText(reset.error)}
            </p>
          )}
          <Button type="submit" busy={reset.isPending}>
            {t('reset.save')}
          </Button>
        </form>
      )}
      <p className="mt-6">
        <Link to="/login" className="font-medium text-brand underline underline-offset-4">
          {t('forgot.back')}
        </Link>
      </p>
    </>
  )
}
