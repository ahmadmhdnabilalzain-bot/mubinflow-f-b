import { inboxApi, QuickReply } from '@mubinflow/contracts'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import {
  Button,
  ConfirmDialog,
  Dialog,
  EmptyState,
  QueryView,
  TextArea,
  TextField,
  useErrorText,
} from '@/shared/ui'

const refreshes = [inboxApi.replies]
const fresh = (): QuickReply => ({ id: crypto.randomUUID(), title: '', titleAr: '', bodyEn: '', bodyAr: '' })

export function Replies() {
  const t = useT('inbox')
  const localName = useLocalName()
  const replies = useApi(inboxApi.replies, { live: ['inbox'] })
  const [editing, setEditing] = useState<QuickReply | null>(null)
  const [removing, setRemoving] = useState<QuickReply | null>(null)
  const remove = useAction(inboxApi.deleteReply, { refreshes, onDone: () => setRemoving(null) })
  const add = (
    <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setEditing(fresh())}>
      {t('replies.add')}
    </Button>
  )
  return (
    <div className="grid max-w-3xl gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-ink-soft">{t('replies.intro')}</p>
        {replies.data && replies.data.length > 0 && add}
      </div>
      <QueryView query={replies}>
        {(list) =>
          list.length === 0 ? (
            <EmptyState title={t('replies.empty')} action={add} />
          ) : (
            <ul className="grid gap-2">
              {list.map((r) => (
                <li key={r.id} className="grid gap-1 rounded-card border border-line bg-surface p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-semibold">{localName({ name: r.title, nameAr: r.titleAr })}</h2>
                    <span className="flex gap-2">
                      <Button variant="secondary" size="sm" onClick={() => setEditing(r)}>
                        {t('common:edit')}
                      </Button>
                      <Button variant="quiet" size="sm" onClick={() => setRemoving(r)}>
                        {t('common:delete')}
                      </Button>
                    </span>
                  </div>
                  <p dir="ltr" lang="en" className="text-sm text-ink-soft">
                    {r.bodyEn}
                  </p>
                  <p dir="rtl" lang="ar" className="text-sm text-ink-soft">
                    {r.bodyAr}
                  </p>
                </li>
              ))}
            </ul>
          )
        }
      </QueryView>
      {editing && <ReplyDialog reply={editing} onClose={() => setEditing(null)} />}
      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        title={t('replies.delete_title')}
        body={removing?.title ?? ''}
        action={t('common:delete')}
        busy={remove.isPending}
        onConfirm={() => removing && remove.mutate({ params: { id: removing.id } })}
      />
    </div>
  )
}

function ReplyDialog({ reply, onClose }: { reply: QuickReply; onClose: () => void }) {
  const t = useT('inbox')
  const errorText = useErrorText('inbox')
  const [values, setValues] = useState(reply)
  const save = useAction(inboxApi.saveReply, { refreshes, onDone: onClose })
  const parsed = QuickReply.safeParse(values)
  const set = (key: keyof QuickReply) => (e: { target: { value: string } }) =>
    setValues((v) => ({ ...v, [key]: e.target.value }))
  const submit = () => {
    if (!parsed.success) return
    const { id, ...body } = parsed.data
    save.mutate({ params: { id }, body })
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('replies.add')}
      footer={
        <Button busy={save.isPending} disabled={!parsed.success} onClick={submit}>
          {t('common:save')}
        </Button>
      }
    >
      <div className="grid gap-4">
        <TextField label={t('replies.title')} value={values.title} onChange={set('title')} />
        <TextField
          label={t('replies.title_ar')}
          dir="rtl"
          lang="ar"
          value={values.titleAr}
          onChange={set('titleAr')}
        />
        <TextArea
          label={t('wording.body_en')}
          dir="ltr"
          lang="en"
          value={values.bodyEn}
          onChange={set('bodyEn')}
        />
        <TextArea
          label={t('wording.body_ar')}
          dir="rtl"
          lang="ar"
          value={values.bodyAr}
          onChange={set('bodyAr')}
        />
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
      </div>
    </Dialog>
  )
}
