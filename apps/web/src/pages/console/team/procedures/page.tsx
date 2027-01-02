import { type Procedure, peopleApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import {
  Button,
  Card,
  Dialog,
  EmptyState,
  PageHeader,
  PrintButton,
  QueryView,
  TextArea,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

function Editor({ procedure, onClose }: { procedure: Procedure; onClose: () => void }) {
  const t = useT('people')
  const toast = useToast()
  const errorText = useErrorText('people')
  const [draft, setDraft] = useState(procedure)
  const save = useAction(peopleApi.saveProcedure, { refreshes: [peopleApi.procedures], onDone: onClose })
  const store = (archived: boolean) =>
    save.mutate(
      { params: { id: draft.id }, body: { title: draft.title, body: draft.body, archived } },
      { onError: (e) => toast('error', errorText(e)) },
    )
  return (
    <Dialog open title={t('procedures.one')} onClose={onClose}>
      <div className="grid gap-3">
        <TextField
          label={t('procedures.name')}
          value={draft.title}
          onChange={(e) => setDraft({ ...draft, title: e.target.value })}
        />
        <TextArea
          label={t('procedures.steps')}
          rows={10}
          value={draft.body}
          onChange={(e) => setDraft({ ...draft, body: e.target.value })}
        />
        <div className="flex flex-wrap justify-end gap-2">
          {procedure.title && (
            <Button variant="quiet" onClick={() => store(true)}>
              {t('procedures.remove')}
            </Button>
          )}
          <Button
            busy={save.isPending}
            disabled={!draft.title.trim() || !draft.body.trim()}
            onClick={() => store(false)}
          >
            {t('common:save')}
          </Button>
        </div>
      </div>
    </Dialog>
  )
}

export default function ProceduresPage() {
  const t = useT('people')
  const procedures = useApi(peopleApi.procedures, { live: ['people.procedures'] })
  const [editing, setEditing] = useState<Procedure | null>(null)
  const add = (
    <Button onClick={() => setEditing({ id: newId(), title: '', body: '' })}>{t('procedures.add')}</Button>
  )
  return (
    <>
      <PageHeader
        title={t('procedures.title')}
        intro={t('procedures.intro')}
        actions={
          <>
            <PrintButton />
            {add}
          </>
        }
      />
      <QueryView query={procedures}>
        {(items) =>
          items.length === 0 ? (
            <EmptyState title={t('procedures.empty')} body={t('procedures.intro')} action={add} />
          ) : (
            <div className="grid gap-4">
              {items.map((p) => (
                <Card key={p.id} title={p.title}>
                  <p dir="auto" className="whitespace-pre-line">
                    {p.body}
                  </p>
                  <Button variant="secondary" className="mt-3 print:hidden" onClick={() => setEditing(p)}>
                    {t('common:edit')}
                  </Button>
                </Card>
              ))}
            </div>
          )
        }
      </QueryView>
      {editing && <Editor procedure={editing} onClose={() => setEditing(null)} />}
    </>
  )
}
