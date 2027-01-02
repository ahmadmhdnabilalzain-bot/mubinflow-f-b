import { customersApi, type Notice, NoticeKind } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { Plus } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { useOperator } from '@/entities/operator'
import { RuleWriting } from '@/features/rules/rule-writing'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Card,
  CheckboxField,
  Dialog,
  EmptyState,
  PageHeader,
  QueryView,
  SelectField,
  TextArea,
  TextField,
  useErrorText,
} from '@/shared/ui'

export default function MessagesPage() {
  const t = useT('operator')
  const { lang } = useI18n()
  const format = useFormat()
  const { can, isSeller } = useOperator()
  const [editing, setEditing] = useState<Notice | 'new' | null>(null)
  const query = useApi(customersApi.operatorNotices)
  const resolve = useAction(customersApi.resolveNotice, { refreshes: [customersApi.operatorNotices] })
  const add = isSeller && can('messages') && (
    <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setEditing('new')}>
      {t('notice.write')}
    </Button>
  )
  return (
    <>
      <PageHeader title={t('nav.messages')} intro={t('notice.intro')} actions={add} />
      <QueryView query={query}>
        {(notices) =>
          notices.length === 0 ? (
            <EmptyState title={t('notice.none')} action={add} />
          ) : (
            <div className="grid gap-3">
              {notices.map((n) => (
                <Card key={n.id}>
                  <div className="grid gap-2">
                    <p className="flex flex-wrap items-center gap-2 font-medium">
                      <Badge tone={n.kind === 'incident' ? 'danger' : 'info'}>
                        {t(`notice.kind_${n.kind}`)}
                      </Badge>
                      {lang === 'ar' ? n.titleAr : n.titleEn}
                      {n.resolvedAt && <Badge tone="good">{t('notice.over')}</Badge>}
                    </p>
                    <p>{lang === 'ar' ? n.bodyAr : n.bodyEn}</p>
                    <p className="text-sm text-ink-soft num">
                      {format.dateTime(n.startsAt)}
                      {n.endsAt && ` – ${format.dateTime(n.endsAt)}`}
                    </p>
                    {isSeller && can('messages') && !n.resolvedAt && (
                      <div className="flex gap-2">
                        <Button size="sm" variant="secondary" onClick={() => setEditing(n)}>
                          {t('notice.change')}
                        </Button>
                        <Button
                          size="sm"
                          variant="quiet"
                          onClick={() => resolve.mutate({ params: { id: n.id } })}
                        >
                          {t('notice.resolve')}
                        </Button>
                      </div>
                    )}
                  </div>
                </Card>
              ))}
            </div>
          )
        }
      </QueryView>
      <RuleWriting />
      {editing && <Edit notice={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </>
  )
}

/** The value a date and time field shows, in the reader's own time. */
const toField = (iso: string | null | undefined) => {
  if (!iso) return ''
  const at = new Date(iso)
  return new Date(at.getTime() - at.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}

function Edit({ notice, onClose }: { notice: Notice | null; onClose: () => void }) {
  const t = useT('operator')
  const errorText = useErrorText('operator')
  const [id] = useState(() => notice?.id ?? newId())
  const [kind, setKind] = useState(notice?.kind ?? 'info')
  const [titleEn, setTitleEn] = useState(notice?.titleEn ?? '')
  const [titleAr, setTitleAr] = useState(notice?.titleAr ?? '')
  const [bodyEn, setBodyEn] = useState(notice?.bodyEn ?? '')
  const [bodyAr, setBodyAr] = useState(notice?.bodyAr ?? '')
  const [startsAt, setStartsAt] = useState(toField(notice?.startsAt ?? new Date().toISOString()))
  const [endsAt, setEndsAt] = useState(toField(notice?.endsAt))
  const [emergency, setEmergency] = useState(notice?.emergency ?? false)
  const save = useAction(customersApi.saveNotice, {
    refreshes: [customersApi.operatorNotices],
    onDone: onClose,
  })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    save.mutate({
      params: { id },
      body: {
        kind,
        titleEn,
        titleAr,
        bodyEn,
        bodyAr,
        startsAt: new Date(startsAt).toISOString(),
        endsAt: endsAt ? new Date(endsAt).toISOString() : null,
        emergency,
      },
    })
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('notice.write')}
      footer={
        <Button type="submit" form="notice" busy={save.isPending}>
          {t('notice.publish')}
        </Button>
      }
    >
      <form id="notice" onSubmit={submit} className="grid gap-4">
        <SelectField
          label={t('notice.kind')}
          value={kind}
          onChange={(e) => setKind(NoticeKind.parse(e.target.value))}
          options={NoticeKind.options.map((k) => ({ value: k, label: t(`notice.kind_${k}`) }))}
        />
        <TextField
          label={t('notice.title_en')}
          dir="ltr"
          required
          minLength={3}
          value={titleEn}
          onChange={(e) => setTitleEn(e.target.value)}
        />
        <TextArea
          label={t('notice.body_en')}
          dir="ltr"
          required
          value={bodyEn}
          onChange={(e) => setBodyEn(e.target.value)}
        />
        <TextField
          label={t('notice.title_ar')}
          dir="rtl"
          required
          minLength={3}
          value={titleAr}
          onChange={(e) => setTitleAr(e.target.value)}
        />
        <TextArea
          label={t('notice.body_ar')}
          dir="rtl"
          required
          value={bodyAr}
          onChange={(e) => setBodyAr(e.target.value)}
        />
        <TextField
          label={t('notice.starts')}
          type="datetime-local"
          required
          value={startsAt}
          onChange={(e) => setStartsAt(e.target.value)}
        />
        <TextField
          label={t('notice.ends')}
          type="datetime-local"
          value={endsAt}
          onChange={(e) => setEndsAt(e.target.value)}
        />
        {kind === 'maintenance' && (
          <CheckboxField label={t('notice.emergency')} checked={emergency} onChange={setEmergency} />
        )}
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
      </form>
    </Dialog>
  )
}
