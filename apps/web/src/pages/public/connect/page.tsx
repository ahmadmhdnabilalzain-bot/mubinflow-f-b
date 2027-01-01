import { type CloudLink, LinkInput, syncApi } from '@mubinflow/contracts'
import { CircleCheck } from 'lucide-react'
import { Link, Navigate } from 'react-router'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useZodForm } from '@/shared/lib/form'
import { Button, QueryView, TextField, useErrorText } from '@/shared/ui'

/** The first page on a new computer in a venue: connects it to the company in the cloud. */
export default function ConnectPage() {
  // Nobody is signed in yet, so there are no live updates.
  const link = useApi(syncApi.link, { every: 1_000 })
  return (
    <QueryView query={link}>
      {(data) => {
        if (data.canLink) return <CodeForm suggested={data.cloudUrl} />
        if (data.state === 'copying') return <Copying link={data} />
        if (data.state === 'live') return <Ready />
        return <Navigate to="/login" replace />
      }}
    </QueryView>
  )
}

function CodeForm({ suggested }: { suggested: string | null }) {
  const t = useT('sync')
  const errorText = useErrorText('sync')
  const connect = useAction(syncApi.linkToCloud, { refreshes: [syncApi.link] })
  const form = useZodForm(LinkInput, 'sync', { cloudUrl: suggested ?? '', code: '' })
  const { errors } = form.formState
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">{t('connect.title')}</h1>
      <p className="mt-1 mb-6 text-ink-soft">{t('connect.intro')}</p>
      <form
        noValidate
        onSubmit={form.handleSubmit((body) => connect.mutate({ body }))}
        className="grid gap-5"
      >
        <TextField
          label={t('connect.address')}
          hint={t('connect.address_hint')}
          error={errors.cloudUrl?.message}
          dir="ltr"
          inputMode="url"
          autoCapitalize="none"
          autoCorrect="off"
          {...form.register('cloudUrl')}
        />
        <TextField
          label={t('connect.code')}
          error={errors.code?.message ?? (connect.error ? errorText(connect.error) : undefined)}
          dir="ltr"
          autoComplete="off"
          autoCapitalize="characters"
          className="num"
          {...form.register('code')}
        />
        <Button type="submit" size="lg" busy={connect.isPending}>
          {t('connect.submit')}
        </Button>
      </form>
      <p className="mt-8 text-sm text-ink-soft">
        {t('connect.alone')}{' '}
        <Link to="/sign-up" className="font-medium text-brand-strong underline underline-offset-4">
          {t('connect.alone_link')}
        </Link>
      </p>
    </>
  )
}

function Copying({ link }: { link: CloudLink }) {
  const t = useT('sync')
  const { tables, of } = link.copied ?? { tables: 0, of: 1 }
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">{t('copying.title')}</h1>
      <p className="mt-1 mb-6 text-ink-soft">{t('copying.body')}</p>
      <progress
        aria-label={t('copying.title')}
        value={tables}
        max={of}
        className="h-3 w-full overflow-hidden rounded-full accent-brand"
      />
      {link.lastError && (
        <p role="status" className="mt-4 text-sm text-warn">
          {t('copying.waiting')}
        </p>
      )}
    </>
  )
}

function Ready() {
  const t = useT('sync')
  return (
    <>
      <CircleCheck className="mb-3 size-10 text-brand" aria-hidden />
      <h1 className="text-2xl font-semibold tracking-tight">{t('ready.title')}</h1>
      <p className="mt-1 mb-6 text-ink-soft">{t('ready.body')}</p>
      <Link
        to="/login"
        className="inline-flex h-12 items-center rounded-control bg-brand px-6 font-medium text-on-brand hover:bg-brand-strong"
      >
        {t('ready.sign_in')}
      </Link>
    </>
  )
}
