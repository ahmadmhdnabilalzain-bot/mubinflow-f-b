import { type Reseller, type ResellerInput, resellerApi } from '@mubinflow/contracts'
import { Plus } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { ResellerAccount } from '@/features/operator/reseller-account'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import {
  Badge,
  Button,
  ConfirmDialog,
  Dialog,
  EmptyState,
  PageHeader,
  QueryView,
  Table,
  TextField,
  useErrorText,
} from '@/shared/ui'

export default function ResellersPage() {
  const t = useT('operator')
  const [adding, setAdding] = useState(false)
  const [ending, setEnding] = useState<Reseller | null>(null)
  const [account, setAccount] = useState<Reseller | null>(null)
  const query = useApi(resellerApi.listResellers)
  const end = useAction(resellerApi.endReseller, {
    refreshes: [resellerApi.listResellers],
    onDone: () => setEnding(null),
  })
  const add = (
    <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setAdding(true)}>
      {t('reseller.add')}
    </Button>
  )
  return (
    <>
      <PageHeader title={t('nav.resellers')} intro={t('reseller.intro')} actions={add} />
      <QueryView query={query}>
        {(resellers) =>
          resellers.length === 0 ? (
            <EmptyState title={t('reseller.none')} action={add} />
          ) : (
            <Table
              caption={t('nav.resellers')}
              rows={resellers}
              rowKey={(r) => r.id}
              columns={[
                { key: 'name', header: t('reseller.name'), cell: (r) => <bdi>{r.name}</bdi> },
                { key: 'customers', header: t('nav.customers'), align: 'end', cell: (r) => r.customers },
                {
                  key: 'account',
                  header: t('share.column'),
                  cell: (r) => (
                    <Button size="sm" variant="secondary" onClick={() => setAccount(r)}>
                      {t('share.open')}
                    </Button>
                  ),
                },
                {
                  key: 'end',
                  header: '',
                  align: 'end',
                  cell: (r) =>
                    r.disabled ? (
                      <Badge>{t('reseller.ended')}</Badge>
                    ) : (
                      <Button size="sm" variant="quiet" onClick={() => setEnding(r)}>
                        {t('reseller.end')}
                      </Button>
                    ),
                },
              ]}
            />
          )
        }
      </QueryView>
      {account && (
        <Dialog
          open
          kind="panel"
          onClose={() => setAccount(null)}
          title={t('share.title', { name: account.name })}
        >
          <ResellerAccount id={account.id} />
        </Dialog>
      )}
      {adding && <AddReseller onClose={() => setAdding(false)} />}
      <ConfirmDialog
        open={ending !== null}
        onClose={() => setEnding(null)}
        onConfirm={() => ending && end.mutate({ params: { id: ending.id } })}
        title={t('reseller.end_title', { name: ending?.name ?? '' })}
        body={t('reseller.end_body')}
        action={t('reseller.end')}
        busy={end.isPending}
      />
    </>
  )
}

function AddReseller({ onClose }: { onClose: () => void }) {
  const t = useT('operator')
  const errorText = useErrorText('operator')
  const [form, setForm] = useState<ResellerInput>({ name: '', ownerName: '', email: '', password: '' })
  const create = useAction(resellerApi.createReseller, {
    refreshes: [resellerApi.listResellers],
    onDone: onClose,
  })
  const field = (key: keyof ResellerInput) => ({
    label: t(`reseller.${key}`),
    required: true,
    value: form[key],
    onChange: (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value }),
  })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    create.mutate({ body: form })
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('reseller.add')}
      footer={
        <Button type="submit" form="add-reseller" busy={create.isPending}>
          {t('reseller.add')}
        </Button>
      }
    >
      <form id="add-reseller" onSubmit={submit} className="grid gap-4">
        <TextField {...field('name')} />
        <TextField {...field('ownerName')} />
        <TextField {...field('email')} type="email" dir="ltr" autoComplete="off" />
        <TextField
          {...field('password')}
          type="password"
          dir="ltr"
          autoComplete="new-password"
          minLength={10}
        />
        {create.error && (
          <p role="alert" className="text-danger">
            {errorText(create.error)}
          </p>
        )}
      </form>
    </Dialog>
  )
}
