import { AddPictureInput, floorApi, type PictureSubject, type VenuePicture } from '@mubinflow/contracts'
import { ArrowDown, ArrowUp, ImagePlus, Pencil, Sparkles, Trash2 } from 'lucide-react'
import { type FormEvent, useId, useState } from 'react'
import { fileUrl, uploadFile, useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import {
  Badge,
  Button,
  Card,
  CheckboxField,
  ConfirmDialog,
  Dialog,
  IconButton,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

/** The photos of one thing: the venue, an area or a table. */
export function PicturesPanel({
  title,
  subject,
  subjectId,
  branchId,
}: {
  title: string
  subject: PictureSubject
  subjectId?: string | undefined
  branchId: string
}) {
  const t = useT('floor')
  const errorText = useErrorText('floor')
  const toast = useToast()
  const { lang } = useI18n()
  const fileInput = useId()
  const all = useApi(floorApi.pictures, { live: ['floor'] })
  const [file, setFile] = useState<File | null>(null)
  const [editing, setEditing] = useState<VenuePicture | null>(null)
  const [removing, setRemoving] = useState<VenuePicture | null>(null)
  const refreshes = [floorApi.pictures]
  const onError = (error: unknown) => toast('error', errorText(error))
  const sort = useAction(floorApi.sortPictures, { refreshes })
  const remove = useAction(floorApi.removePicture, { refreshes, onDone: () => setRemoving(null) })
  const approve = useAction(floorApi.approvePicture, { refreshes })
  const make = useAction(floorApi.makeAreaPicture, { refreshes })
  const here = (all.data?.pictures ?? []).filter(
    (p) => p.subject === subject && p.subjectId === (subject === 'venue' ? branchId : subjectId),
  )
  const move = (index: number, by: -1 | 1) => {
    const ids = here.map((p) => p.id)
    const [id] = ids.splice(index, 1)
    ids.splice(index + by, 0, id as string)
    sort.mutate({ body: { ids } }, { onError })
  }
  return (
    <Card title={title}>
      <div className="grid gap-3">
        {here.length === 0 && <p className="text-sm text-ink-soft">{t('picture.none')}</p>}
        <ul className="grid gap-3">
          {here.map((p, index) => (
            <li key={p.id} className="grid grid-cols-[5rem_minmax(0,1fr)] gap-3" data-testid="picture">
              <img
                src={fileUrl(p.fileId, 320)}
                alt={lang === 'ar' ? p.altAr : p.altEn}
                className="size-20 rounded-control border border-line object-cover"
              />
              <div className="grid content-start gap-1">
                <p className="text-sm">
                  <bdi>{lang === 'ar' ? p.altAr : p.altEn}</bdi>
                </p>
                <div className="flex flex-wrap gap-1">
                  {p.source === 'made' && <Badge>{t('picture.illustration')}</Badge>}
                  {p.status === 'waiting' && <Badge>{t('picture.waiting')}</Badge>}
                  {p.view && <Badge>{t('picture.view')}</Badge>}
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  <IconButton
                    label={t('picture.earlier')}
                    size="sm"
                    disabled={index === 0}
                    onClick={() => move(index, -1)}
                  >
                    <ArrowUp className="size-4" aria-hidden />
                  </IconButton>
                  <IconButton
                    label={t('picture.later')}
                    size="sm"
                    disabled={index === here.length - 1}
                    onClick={() => move(index, 1)}
                  >
                    <ArrowDown className="size-4" aria-hidden />
                  </IconButton>
                  <IconButton label={t('picture.change')} size="sm" onClick={() => setEditing(p)}>
                    <Pencil className="size-4" aria-hidden />
                  </IconButton>
                  <IconButton label={t('picture.remove')} size="sm" onClick={() => setRemoving(p)}>
                    <Trash2 className="size-4" aria-hidden />
                  </IconButton>
                  {p.status === 'waiting' && (
                    <Button
                      size="sm"
                      busy={approve.isPending}
                      onClick={() => approve.mutate({ params: { id: p.id } }, { onError })}
                    >
                      {t('picture.approve')}
                    </Button>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-2">
          <label
            htmlFor={fileInput}
            className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-control border border-line px-3 font-medium focus-within:outline-3 focus-within:outline-brand hover:bg-sunken"
          >
            <ImagePlus className="size-4" aria-hidden />
            {t('picture.add')}
            <input
              id={fileInput}
              type="file"
              accept="image/*"
              aria-label={`${t('picture.add')}: ${title}`}
              className="sr-only"
              onChange={(e) => {
                setFile(e.target.files?.[0] ?? null)
                e.target.value = ''
              }}
            />
          </label>
          {subject === 'area' && all.data?.canMake && (
            <Button
              variant="secondary"
              busy={make.isPending}
              icon={<Sparkles className="size-4" aria-hidden />}
              onClick={() => make.mutate({ params: { id: subjectId ?? '' } }, { onError })}
            >
              {t('picture.make')}
            </Button>
          )}
        </div>
      </div>
      {file && (
        <AddDialog file={file} subject={subject} subjectId={subjectId} onClose={() => setFile(null)} />
      )}
      {editing && <ChangeDialog picture={editing} onClose={() => setEditing(null)} />}
      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        onConfirm={() => removing && remove.mutate({ params: { id: removing.id } }, { onError })}
        title={t('picture.remove')}
        body={t('picture.remove_body')}
        action={t('picture.remove')}
        busy={remove.isPending}
      />
    </Card>
  )
}

function Words({
  altEn,
  altAr,
  onChange,
}: {
  altEn: string
  altAr: string
  onChange: (words: { altEn?: string; altAr?: string }) => void
}) {
  const t = useT('floor')
  return (
    <>
      <TextField
        label={t('picture.alt_en')}
        hint={t('picture.alt_hint')}
        dir="ltr"
        lang="en"
        value={altEn}
        onChange={(e) => onChange({ altEn: e.target.value })}
      />
      <TextField
        label={t('picture.alt_ar')}
        dir="rtl"
        lang="ar"
        value={altAr}
        onChange={(e) => onChange({ altAr: e.target.value })}
      />
    </>
  )
}

/** Nothing is sent until the words are written and the question about people is answered. */
function AddDialog({
  file,
  subject,
  subjectId,
  onClose,
}: {
  file: File
  subject: PictureSubject
  subjectId?: string | undefined
  onClose: () => void
}) {
  const t = useT('floor')
  const errorText = useErrorText('floor')
  const [form, setForm] = useState({ altEn: '', altAr: '', view: false, showsPeople: false, consent: false })
  const [problem, setProblem] = useState<string>()
  const [sending, setSending] = useState(false)
  const add = useAction(floorApi.addPicture, { refreshes: [floorApi.pictures], onDone: onClose })
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const words = AddPictureInput.omit({ fileId: true }).safeParse({
      ...form,
      subject,
      subjectId: subject === 'venue' ? undefined : subjectId,
    })
    if (!words.success) return setProblem(t('picture.check'))
    if (form.showsPeople && !form.consent) return setProblem(t('errors.consent_needed'))
    setProblem(undefined)
    setSending(true)
    try {
      const { id } = await uploadFile(file, { isPublic: true })
      await add.mutateAsync({ body: { ...words.data, fileId: id } })
    } catch (error) {
      setProblem(errorText(error))
    } finally {
      setSending(false)
    }
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('picture.add')}
      footer={
        <Button type="submit" form="picture-form" busy={sending}>
          {t('common:save')}
        </Button>
      }
    >
      <form id="picture-form" onSubmit={submit} className="grid gap-4">
        <p className="text-sm text-ink-soft">
          <bdi>{file.name}</bdi>
        </p>
        <Words altEn={form.altEn} altAr={form.altAr} onChange={(words) => setForm({ ...form, ...words })} />
        {subject === 'table' && (
          <CheckboxField
            label={t('picture.is_view')}
            checked={form.view}
            onChange={(view) => setForm({ ...form, view })}
          />
        )}
        <CheckboxField
          label={t('picture.people')}
          checked={form.showsPeople}
          onChange={(showsPeople) => setForm({ ...form, showsPeople, consent: false })}
        />
        {form.showsPeople && (
          <div className="grid gap-2 rounded-card border border-warn bg-warn-soft p-3">
            <p className="text-sm">{t('picture.people_warning')}</p>
            <CheckboxField
              label={t('picture.consent')}
              checked={form.consent}
              onChange={(consent) => setForm({ ...form, consent })}
            />
          </div>
        )}
        {problem && (
          <p role="alert" className="text-danger">
            {problem}
          </p>
        )}
      </form>
    </Dialog>
  )
}

function ChangeDialog({ picture, onClose }: { picture: VenuePicture; onClose: () => void }) {
  const t = useT('floor')
  const errorText = useErrorText('floor')
  const [form, setForm] = useState({ altEn: picture.altEn, altAr: picture.altAr, view: picture.view })
  const save = useAction(floorApi.savePicture, { refreshes: [floorApi.pictures], onDone: onClose })
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('picture.change')}
      footer={
        <Button
          busy={save.isPending}
          disabled={form.altEn.trim().length < 3 || form.altAr.trim().length < 3}
          onClick={() => save.mutate({ params: { id: picture.id }, body: form })}
        >
          {t('common:save')}
        </Button>
      }
    >
      <div className="grid gap-4">
        <Words altEn={form.altEn} altAr={form.altAr} onChange={(words) => setForm({ ...form, ...words })} />
        {picture.subject === 'table' && (
          <CheckboxField
            label={t('picture.is_view')}
            checked={form.view}
            onChange={(view) => setForm({ ...form, view })}
          />
        )}
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
      </div>
    </Dialog>
  )
}
