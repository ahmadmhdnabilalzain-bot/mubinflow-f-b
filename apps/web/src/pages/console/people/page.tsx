import { identityApi, type User } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { PersonDialog } from '@/features/identity/person-dialog'
import { type CustomRole, RoleDialog } from '@/features/identity/role-dialog'
import { useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { Badge, Button, EmptyState, PageHeader, QueryView, Table, Tabs } from '@/shared/ui'

export default function PeoplePage() {
  const t = useT('identity')
  const [tab, setTab] = useState('people')
  const [person, setPerson] = useState<User | 'new' | null>(null)
  const [role, setRole] = useState<CustomRole | null>(null)
  const roles = useApi(identityApi.listRoles)
  const plus = <Plus className="size-4" aria-hidden />
  return (
    <>
      <PageHeader
        title={t('people.title')}
        intro={t('people.intro')}
        actions={
          tab === 'people' ? (
            <Button icon={plus} onClick={() => setPerson('new')}>
              {t('people.add')}
            </Button>
          ) : (
            <Button icon={plus} onClick={() => setRole({ id: newId(), name: '', permissions: [] })}>
              {t('roles.add')}
            </Button>
          )
        }
      />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          {
            key: 'people',
            label: t('people.tab'),
            content: <PeopleList roles={roles.data ?? []} onOpen={setPerson} />,
          },
          {
            key: 'roles',
            label: t('roles.tab'),
            content: (
              <QueryView query={roles}>
                {(items) =>
                  items.length === 0 ? (
                    <EmptyState title={t('roles.empty')} />
                  ) : (
                    <Table
                      caption={t('roles.tab')}
                      rows={items}
                      rowKey={(r) => r.id}
                      onOpen={setRole}
                      columns={[
                        { key: 'name', header: t('roles.name'), cell: (r) => r.name },
                        {
                          key: 'count',
                          header: t('roles.permissions'),
                          cell: (r) => t('roles.count', { count: r.permissions.length }),
                        },
                      ]}
                    />
                  )
                }
              </QueryView>
            ),
          },
        ]}
      />
      {person && (
        <PersonDialog
          person={person === 'new' ? null : person}
          roles={roles.data ?? []}
          onClose={() => setPerson(null)}
        />
      )}
      {role && <RoleDialog role={role} onClose={() => setRole(null)} />}
    </>
  )
}

function PeopleList({ roles, onOpen }: { roles: CustomRole[]; onOpen: (user: User) => void }) {
  const t = useT('identity')
  const localName = useLocalName()
  const { me } = useSession()
  const users = useApi(identityApi.listUsers)
  const roleName = (r: User['roles'][number]) => {
    const name = r.builtinRole
      ? t(`role.${r.builtinRole}`)
      : (roles.find((c) => c.id === r.roleId)?.name ?? '')
    const branch = me.branches.find((b) => b.id === r.branchId)
    return branch ? `${name} (${localName(branch)})` : name
  }
  return (
    <QueryView query={users}>
      {(items) => (
        <Table
          caption={t('people.title')}
          rows={items}
          rowKey={(u) => u.id}
          onOpen={onOpen}
          columns={[
            { key: 'name', header: t('people.name'), cell: localName },
            { key: 'role', header: t('people.role'), cell: (u) => u.roles.map(roleName).join(', ') },
            {
              key: 'signs_in',
              header: t('people.signs_in'),
              optional: true,
              cell: (u) =>
                [u.hasPin && t('people.by_pin'), u.hasPassword && t('people.by_password')]
                  .filter(Boolean)
                  .join(', ') || t('people.by_nothing'),
            },
            {
              key: 'status',
              header: t('branch.status'),
              cell: (u) => (
                <Badge tone={u.status === 'active' ? 'good' : 'neutral'}>
                  {t(`people.status.${u.status}`)}
                </Badge>
              ),
            },
          ]}
        />
      )}
    </QueryView>
  )
}
