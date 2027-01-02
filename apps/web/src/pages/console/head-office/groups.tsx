import { type BranchGroup, identityApi, manyBranchesApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, Card, Dialog, EmptyState, QueryView, SelectField, TextField, useToast } from '@/shared/ui'
import { BranchPicker, useBranchName, useFailed } from './shared.tsx'

const REFRESH = [manyBranchesApi.branchGroups]

export function Groups() {
  const t = useT('segments')
  const groups = useApi(manyBranchesApi.branchGroups, { live: ['segments'] })
  const [editing, setEditing] = useState<BranchGroup | 'new' | null>(null)
  const [managing, setManaging] = useState<BranchGroup | null>(null)
  const branch = useBranchName()
  const { can } = useSession()
  const failed = useFailed()
  const remove = useAction(manyBranchesApi.removeBranchGroup, { refreshes: REFRESH })
  const add = <Button onClick={() => setEditing('new')}>{t('head.add_group')}</Button>
  return (
    <div className="grid gap-3">
      <QueryView query={groups}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState title={t('head.no_groups')} action={add} />
          ) : (
            <>
              <div>{add}</div>
              {rows.map((g) => (
                <Card key={g.id} title={g.name}>
                  <p className="mb-3">
                    <bdi>{g.branchIds.map(branch).join('، ')}</bdi>
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="secondary" onClick={() => setEditing(g)}>
                      {t('edit')}
                    </Button>
                    {can('identity.manage_users') && (
                      <Button size="sm" variant="secondary" onClick={() => setManaging(g)}>
                        {t('head.set_manager')}
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="quiet"
                      onClick={() => remove.mutate({ params: { id: g.id } }, failed)}
                    >
                      {t('head.remove')}
                    </Button>
                  </div>
                </Card>
              ))}
            </>
          )
        }
      </QueryView>
      {editing && <GroupForm start={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {managing && <ManagerForm group={managing} onClose={() => setManaging(null)} />}
    </div>
  )
}

function GroupForm({ start, onClose }: { start: BranchGroup | null; onClose: () => void }) {
  const t = useT('segments')
  const failed = useFailed()
  const [id] = useState(() => start?.id ?? newId())
  const [name, setName] = useState(start?.name ?? '')
  const [branchIds, setBranchIds] = useState(start?.branchIds ?? [])
  const save = useAction(manyBranchesApi.saveBranchGroup, { refreshes: REFRESH, onDone: onClose })
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('head.add_group')}
      footer={
        <Button
          disabled={!name.trim() || branchIds.length === 0}
          busy={save.isPending}
          onClick={() => save.mutate({ params: { id }, body: { name, branchIds } }, failed)}
        >
          {t('common:save')}
        </Button>
      }
    >
      <div className="grid gap-3">
        <TextField label={t('head.group_name')} value={name} onChange={(e) => setName(e.target.value)} />
        <BranchPicker value={branchIds} onChange={setBranchIds} />
      </div>
    </Dialog>
  )
}

function ManagerForm({ group, onClose }: { group: BranchGroup; onClose: () => void }) {
  const t = useT('segments')
  const toast = useToast()
  const failed = useFailed()
  const users = useApi(identityApi.listUsers)
  const [userId, setUserId] = useState('')
  const save = useAction(manyBranchesApi.setAreaManager, {
    onDone: () => {
      toast('done', t('head.manager_set'))
      onClose()
    },
  })
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('head.set_manager')}
      description={t('head.manager_hint', { count: group.branchIds.length })}
      footer={
        <Button
          disabled={!userId}
          busy={save.isPending}
          onClick={() => save.mutate({ params: { id: group.id }, body: { userId } }, failed)}
        >
          {t('common:save')}
        </Button>
      }
    >
      <SelectField
        label={t('head.person')}
        placeholder="—"
        value={userId}
        onChange={(e) => setUserId(e.target.value)}
        options={(users.data ?? []).map((u) => ({ value: u.id, label: u.name }))}
      />
    </Dialog>
  )
}
