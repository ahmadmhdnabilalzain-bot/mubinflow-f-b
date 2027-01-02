import {
  type CustomerSummary,
  customersApi,
  EMIRATES,
  type NewCustomer,
  VENUE_TYPES,
} from '@mubinflow/contracts'
import { Plus } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { useNavigate } from 'react-router'
import { useOperator } from '@/entities/operator'
import { Drills } from '@/features/operator/restore-drills'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  ExportButton,
  PageHeader,
  QueryView,
  SelectField,
  Table,
  TextField,
  useErrorText,
} from '@/shared/ui'

export default function CustomersPage() {
  const t = useT('operator')
  const format = useFormat()
  const { can, isSeller } = useOperator()
  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const [adding, setAdding] = useState(false)
  // The console has no live line, so it asks again by itself.
  const query = useApi(customersApi.listCustomers, { every: 30_000 })
  const add = can('customers_create') && (
    <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setAdding(true)}>
      {t('customers.add')}
    </Button>
  )
  const standing = (c: CustomerSummary) =>
    c.closedOn ? (
      <Badge>{t('customer.closed_on', { date: format.date(c.closedOn) })}</Badge>
    ) : c.level !== 'full' ? (
      <Badge tone="danger">{t(`level.${c.level}`)}</Badge>
    ) : c.status === 'trial' ? (
      <Badge tone="info">{t('customers.trial')}</Badge>
    ) : c.status === 'active' ? (
      <Badge tone="good">{t(`plan.${c.plan}`)}</Badge>
    ) : (
      <Badge>{t('customers.not_billed')}</Badge>
    )
  return (
    <>
      <PageHeader
        title={t('nav.customers')}
        intro={t('customers.intro')}
        actions={
          <>
            <ExportButton
              fileName="customers"
              rows={query.data ?? []}
              columns={[
                { header: t('customers.name'), value: (c) => c.name },
                { header: t('customers.plan'), value: (c) => (c.plan ? t(`plan.${c.plan}`) : c.status) },
                { header: t('customers.branches'), value: (c) => c.branches, kind: 'number' },
                { header: t('customers.owed'), value: (c) => c.owedFils, kind: 'money' },
                { header: t('customers.last_active'), value: (c) => c.lastActiveAt, kind: 'date' },
                {
                  header: t('customers.problems'),
                  value: (c) => c.problems.map((p) => t(`problem.${p.code}`)).join(', '),
                },
              ]}
            />
            {add}
          </>
        }
      />
      <Drills />
      <QueryView query={query}>
        {(all) => {
          const wanted = search.trim().toLocaleLowerCase()
          const rows = all.filter((c) => c.name.toLocaleLowerCase().includes(wanted))
          if (all.length === 0) {
            return <EmptyState title={t('customers.empty')} body={t('customers.empty_body')} action={add} />
          }
          const attention = all.filter((c) => c.problems.length > 0).length
          return (
            <div className="grid gap-4">
              <p className="font-medium" role="status">
                {attention ? t('customers.attention', { count: attention }) : t('customers.all_well')}
              </p>
              <TextField
                label={t('customers.find')}
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="max-w-sm"
              />
              <Table
                caption={t('nav.customers')}
                rows={rows}
                rowKey={(c) => c.id}
                onOpen={(c) => navigate(`/operator/customers/${c.id}`)}
                columns={[
                  {
                    key: 'name',
                    header: t('customers.name'),
                    cell: (c) => (
                      <span className="grid">
                        <bdi>{c.name}</bdi>
                        {isSeller && c.resellerName && (
                          <span className="text-sm font-normal text-ink-soft">
                            {t('customers.sold_by', { name: c.resellerName })}
                          </span>
                        )}
                      </span>
                    ),
                  },
                  { key: 'standing', header: t('customers.plan'), cell: standing },
                  {
                    key: 'problems',
                    header: t('customers.problems'),
                    cell: (c) => (
                      <span className="flex flex-wrap gap-1">
                        {c.problems.map((p) => (
                          <Badge key={`${p.code}${p.branchName}`} tone="warn">
                            {t(`problem.${p.code}`)}
                          </Badge>
                        ))}
                      </span>
                    ),
                  },
                  {
                    key: 'active',
                    header: t('customers.last_active'),
                    optional: true,
                    cell: (c) => (c.lastActiveAt ? format.dateTime(c.lastActiveAt) : '–'),
                  },
                  {
                    key: 'branches',
                    header: t('customers.branches'),
                    optional: true,
                    align: 'end',
                    cell: (c) => c.branches,
                  },
                  {
                    key: 'owed',
                    header: t('customers.owed'),
                    optional: true,
                    align: 'end',
                    cell: (c) => (c.owedFils ? format.money(c.owedFils) : '–'),
                  },
                ]}
              />
            </div>
          )
        }}
      </QueryView>
      {adding && <AddCustomer onClose={() => setAdding(false)} />}
    </>
  )
}

function AddCustomer({ onClose }: { onClose: () => void }) {
  const t = useT('operator')
  const common = useT('common')
  const errorText = useErrorText('operator')
  const navigate = useNavigate()
  const [form, setForm] = useState<NewCustomer>({
    companyName: '',
    ownerName: '',
    email: '',
    password: '',
    language: 'en',
    branchName: '',
    emirate: 'DXB',
    venueType: 'restaurant',
  })
  const create = useAction(customersApi.createCustomer, {
    onDone: ({ id }) => navigate(`/operator/customers/${id}`),
  })
  const field = (key: 'companyName' | 'ownerName' | 'email' | 'password' | 'branchName') => ({
    label: t(`new.${key}`),
    value: form[key],
    required: true,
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
      title={t('customers.add')}
      footer={
        <Button type="submit" form="add-customer" busy={create.isPending}>
          {t('customers.add')}
        </Button>
      }
    >
      <form id="add-customer" onSubmit={submit} className="grid gap-4">
        <TextField {...field('companyName')} />
        <TextField {...field('branchName')} />
        <SelectField
          label={t('new.emirate')}
          value={form.emirate}
          onChange={(e) => setForm({ ...form, emirate: e.target.value as NewCustomer['emirate'] })}
          options={EMIRATES.map((e) => ({ value: e, label: common(`emirate.${e}`) }))}
        />
        <SelectField
          label={t('new.venueType')}
          value={form.venueType}
          onChange={(e) => setForm({ ...form, venueType: e.target.value as NewCustomer['venueType'] })}
          options={VENUE_TYPES.map((v) => ({ value: v, label: common(`venue.${v}`) }))}
        />
        <TextField {...field('ownerName')} />
        <TextField {...field('email')} type="email" dir="ltr" autoComplete="off" />
        <TextField
          {...field('password')}
          hint={t('new.password_hint')}
          dir="ltr"
          autoComplete="off"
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
