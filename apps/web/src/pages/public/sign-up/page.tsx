import { identityApi, SignUpInput } from '@mubinflow/contracts'
import { Link, useNavigate } from 'react-router'
import { BranchRuleFields } from '@/features/identity/branch-fields'
import { useAction } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { useZodForm } from '@/shared/lib/form'
import { Button, TextField, useErrorText } from '@/shared/ui'

export default function SignUpPage() {
  const t = useT('identity')
  const { lang } = useI18n()
  const errorText = useErrorText('identity')
  const navigate = useNavigate()
  const signUp = useAction(identityApi.signUp, { onDone: () => navigate('/') })
  const form = useZodForm(SignUpInput, 'identity', {
    companyName: '',
    ownerName: '',
    email: '',
    password: '',
    language: lang,
    branch: { name: '', venueTypes: [] },
  })
  const { errors } = form.formState
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">{t('signup.title')}</h1>
      <p className="mt-1 mb-6 text-ink-soft">{t('signup.intro')}</p>
      <form noValidate onSubmit={form.handleSubmit((body) => signUp.mutate({ body }))} className="grid gap-5">
        <TextField
          label={t('signup.company')}
          error={errors.companyName?.message}
          autoComplete="organization"
          {...form.register('companyName')}
        />
        <TextField
          label={t('signup.branch')}
          hint={t('signup.branch_hint')}
          error={errors.branch?.name?.message}
          {...form.register('branch.name')}
        />
        <BranchRuleFields control={form.control} prefix="branch." />
        <TextField
          label={t('signup.owner')}
          error={errors.ownerName?.message}
          autoComplete="name"
          {...form.register('ownerName')}
        />
        <TextField
          label={t('signup.phone')}
          type="tel"
          dir="ltr"
          autoComplete="tel"
          error={errors.phone?.message}
          {...form.register('phone')}
        />
        <TextField
          label={t('login.email')}
          type="email"
          dir="ltr"
          autoComplete="email"
          error={errors.email?.message}
          {...form.register('email')}
        />
        <TextField
          label={t('login.password')}
          type="password"
          dir="ltr"
          autoComplete="new-password"
          hint={t('signup.password_hint')}
          error={errors.password?.message}
          {...form.register('password')}
        />
        {signUp.error && (
          <p role="alert" className="text-danger">
            {errorText(signUp.error)}
          </p>
        )}
        <Button type="submit" busy={signUp.isPending}>
          {t('signup.submit')}
        </Button>
      </form>
      <p className="mt-8 text-ink-soft">
        {t('signup.have')}{' '}
        <Link to="/login" className="font-medium text-brand underline underline-offset-4">
          {t('login.submit')}
        </Link>
      </p>
    </>
  )
}
