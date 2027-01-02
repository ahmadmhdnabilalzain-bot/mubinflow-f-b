import {
  OPERATOR_ROLES,
  type OperatorMember,
  type OperatorRole,
  operatorStaffApi,
} from '@mubinflow/contracts'
import { Plus } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { useOperator } from '@/entities/operator'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import {
  Badge,
  Button,
  Card,
  CheckboxField,
  Dialog,
  PageHeader,
  QueryView,
  SelectField,
  Table,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

export default function TeamPage() {
  const t = useT('operator')
  const { can } = useOperator()
  const [editing, setEditing] = useState<OperatorMember | 'new' | null>(null)
  return (
    <>
      <PageHeader
        title={t('nav.team')}
        intro={t('team.intro')}
        actions={
          can('staff') && (
            <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setEditing('new')}>
              {t('team.add')}
            </Button>
          )
        }
      />
      <div className="grid gap-6">
        {can('staff') && <People onOpen={setEditing} />}
        <MyPassword />
      </div>
      {editing && <Edit person={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </>
  )
}

function People({ onOpen }: { onOpen: (person: OperatorMember) => void }) {
  const t = useT('operator')
  const query = useApi(operatorStaffApi.listStaff)
  return (
    <QueryView query={query}>
      {(people) => (
        <Table
          caption={t('nav.team')}
          rows={people}
          rowKey={(p) => p.id}
          onOpen={onOpen}
          columns={[
            { key: 'name', header: t('team.name'), cell: (p) => <bdi>{p.name}</bdi> },
            { key: 'role', header: t('team.role'), cell: (p) => t(`role.${p.role}`) },
            {
              key: 'email',
              header: t('login.email'),
              optional: true,
              cell: (p) => <bdi dir="ltr">{p.email}</bdi>,
            },
            {
              key: 'state',
              header: t('team.state'),
              cell: (p) =>
                p.disabled ? (
                  <Badge>{t('team.off')}</Badge>
                ) : p.twoStep ? (
                  <Badge tone="good">{t('team.ready')}</Badge>
                ) : (
                  <Badge tone="warn">{t('team.not_signed_in')}</Badge>
                ),
            },
          ]}
        />
      )}
    </QueryView>
  )
}

function Edit({ person, onClose }: { person: OperatorMember | null; onClose: () => void }) {
  const t = useT('operator')
  const errorText = useErrorText('operator')
  const [name, setName] = useState(person?.name ?? '')
  const [email, setEmail] = useState(person?.email ?? '')
  const [role, setRole] = useState<OperatorRole>(person?.role ?? 'support')
  const [password, setPassword] = useState('')
  const [disabled, setDisabled] = useState(person?.disabled ?? false)
  const [resetTwoStep, setReset] = useState(false)
  const options = { refreshes: [operatorStaffApi.listStaff], onDone: onClose }
  const create = useAction(operatorStaffApi.createStaff, options)
  const update = useAction(operatorStaffApi.updateStaff, options)
  const error = create.error ?? update.error
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const body = { name, email, role, ...(password ? { password } : {}) }
    if (person) update.mutate({ params: { id: person.id }, body: { ...body, disabled, resetTwoStep } })
    else create.mutate({ body })
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={person ? person.name : t('team.add')}
      footer={
        <Button type="submit" form="staff" busy={create.isPending || update.isPending}>
          {t('team.save')}
        </Button>
      }
    >
      <form id="staff" onSubmit={submit} className="grid gap-4">
        <TextField label={t('team.name')} required value={name} onChange={(e) => setName(e.target.value)} />
        <TextField
          label={t('login.email')}
          type="email"
          dir="ltr"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <SelectField
          label={t('team.role')}
          value={role}
          onChange={(e) => setRole(e.target.value as OperatorRole)}
          options={OPERATOR_ROLES.map((r) => ({ value: r, label: t(`role.${r}`) }))}
        />
        <TextField
          label={person ? t('team.new_password') : t('team.first_password')}
          type="password"
          dir="ltr"
          autoComplete="new-password"
          minLength={10}
          required={!person}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {person && (
          <>
            <CheckboxField label={t('team.disable')} checked={disabled} onChange={setDisabled} />
            <CheckboxField label={t('team.reset')} checked={resetTwoStep} onChange={setReset} />
          </>
        )}
        {error && (
          <p role="alert" className="text-danger">
            {errorText(error)}
          </p>
        )}
      </form>
    </Dialog>
  )
}

function MyPassword() {
  const t = useT('operator')
  const toast = useToast()
  const errorText = useErrorText('operator')
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const change = useAction(operatorStaffApi.changeOperatorPassword, {
    onDone: () => {
      setCurrent('')
      setNext('')
      toast('done', t('subscription.saved'))
    },
  })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    change.mutate({ body: { current, next } })
  }
  return (
    <Card title={t('team.my_password')} className="max-w-xl">
      <form onSubmit={submit} className="grid gap-3">
        <TextField
          label={t('team.current_password')}
          type="password"
          dir="ltr"
          autoComplete="current-password"
          required
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
        />
        <TextField
          label={t('team.new_password')}
          type="password"
          dir="ltr"
          autoComplete="new-password"
          minLength={10}
          required
          value={next}
          onChange={(e) => setNext(e.target.value)}
        />
        <Button type="submit" variant="secondary" busy={change.isPending} className="justify-self-start">
          {t('team.change_password')}
        </Button>
        {change.error && (
          <p role="alert" className="text-danger">
            {errorText(change.error)}
          </p>
        )}
      </form>
    </Card>
  )
}
