import { type Checklist, type ChecklistInput, JOBS, type Job, peopleApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { TaskLists } from '@/features/people/task-lists'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import {
  Button,
  CheckboxField,
  Dialog,
  EmptyState,
  IconButton,
  PageHeader,
  QueryView,
  SelectField,
  TextField,
  Toggle,
  useErrorText,
} from '@/shared/ui'

export default function TasksPage() {
  const t = useT('people')
  const localName = useLocalName()
  const lists = useApi(peopleApi.listChecklists, { live: ['people.tasks'] })
  const [editing, setEditing] = useState<Checklist | 'new' | null>(null)
  const add = (
    <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setEditing('new')}>
      {t('tasks.add')}
    </Button>
  )
  return (
    <>
      <PageHeader title={t('tasks.title')} intro={t('tasks.intro')} actions={add} />
      <QueryView query={lists}>
        {(items) =>
          items.length === 0 ? (
            <EmptyState title={t('tasks.empty')} body={t('tasks.emptyBody')} action={add} />
          ) : (
            <div className="grid gap-5">
              <div className="flex flex-wrap gap-2">
                {items.map((l) => (
                  <Button
                    key={l.id}
                    variant="secondary"
                    size="sm"
                    icon={<Pencil className="size-4" aria-hidden />}
                    onClick={() => setEditing(l)}
                  >
                    {localName(l)}
                  </Button>
                ))}
              </div>
              <TaskLists />
            </div>
          )
        }
      </QueryView>
      {editing && <Editor list={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </>
  )
}

const blankItem = () => ({ id: newId(), title: '', titleAr: '', photoRequired: false })

function Editor({ list, onClose }: { list: Checklist | null; onClose: () => void }) {
  const t = useT('people')
  const errorText = useErrorText('people')
  const [id] = useState(() => list?.id ?? newId())
  const [form, setForm] = useState<ChecklistInput>({
    name: list?.name ?? '',
    nameAr: list?.nameAr ?? '',
    moment: list?.moment ?? 'opening',
    job: list?.job ?? null,
    active: list?.active ?? true,
    items: list?.items ?? [blankItem()],
  })
  const save = useAction(peopleApi.saveChecklist, {
    refreshes: [peopleApi.listChecklists, peopleApi.tasks],
    onDone: onClose,
  })
  const set = (next: Partial<ChecklistInput>) => setForm({ ...form, ...next })
  const item = (i: number, next: Partial<ChecklistInput['items'][number]>) =>
    set({ items: form.items.map((x, j) => (j === i ? { ...x, ...next } : x)) })
  const ready = form.name.trim() && form.items.length > 0 && form.items.every((i) => i.title.trim())
  return (
    <Dialog
      open
      kind="panel"
      onClose={onClose}
      title={list ? t('tasks.edit') : t('tasks.add')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          <Button
            busy={save.isPending}
            disabled={!ready}
            onClick={() => save.mutate({ params: { id }, body: form })}
          >
            {t('common:save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
        <TextField
          label={t('tasks.name')}
          value={form.name}
          onChange={(e) => set({ name: e.target.value })}
        />
        <TextField
          label={t('tasks.nameAr')}
          dir="rtl"
          lang="ar"
          value={form.nameAr ?? ''}
          onChange={(e) => set({ nameAr: e.target.value })}
        />
        <div className="grid grid-cols-2 gap-3">
          <SelectField
            label={t('tasks.moment')}
            value={form.moment}
            onChange={(e) => set({ moment: e.target.value as ChecklistInput['moment'] })}
            options={(['opening', 'closing', 'daily'] as const).map((m) => ({
              value: m,
              label: t(`tasks.moment.${m}`),
            }))}
          />
          <SelectField
            label={t('tasks.job')}
            value={form.job ?? ''}
            onChange={(e) => set({ job: (e.target.value || null) as Job | null })}
            options={[
              { value: '', label: t('tasks.everyone') },
              ...JOBS.map((j) => ({ value: j, label: t(`job.${j}`) })),
            ]}
          />
        </div>
        <ol className="grid gap-4">
          {form.items.map((x, i) => (
            <li key={x.id} className="grid gap-2 rounded-control border border-line p-3">
              <div className="flex items-end gap-2">
                <TextField
                  className="flex-1"
                  label={t('tasks.item')}
                  value={x.title}
                  onChange={(e) => item(i, { title: e.target.value })}
                />
                <IconButton
                  label={t('tasks.removeItem')}
                  disabled={form.items.length === 1}
                  onClick={() => set({ items: form.items.filter((_, j) => j !== i) })}
                >
                  <Trash2 className="size-4" aria-hidden />
                </IconButton>
              </div>
              <TextField
                label={t('tasks.itemAr')}
                dir="rtl"
                lang="ar"
                value={x.titleAr ?? ''}
                onChange={(e) => item(i, { titleAr: e.target.value })}
              />
              <CheckboxField
                label={t('tasks.photo')}
                checked={!!x.photoRequired}
                onChange={(photoRequired) => item(i, { photoRequired })}
              />
            </li>
          ))}
        </ol>
        <Button
          variant="secondary"
          icon={<Plus className="size-4" aria-hidden />}
          onClick={() => set({ items: [...form.items, blankItem()] })}
        >
          {t('tasks.addItem')}
        </Button>
        <Toggle label={t('tasks.active')} checked={!!form.active} onChange={(active) => set({ active })} />
      </div>
    </Dialog>
  )
}
