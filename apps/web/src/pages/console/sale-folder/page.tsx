import { DEAL_DOCUMENT_KINDS, type DealFolder, dealroomApi } from '@mubinflow/contracts'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { FilePicker } from '@/features/compliance/common'
import { useAction, useApi } from '@/shared/api'
import { fileUrl } from '@/shared/api/client'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  PageHeader,
  QueryView,
  SelectField,
  TextField,
  useErrorText,
} from '@/shared/ui'

const changes = [dealroomApi.folders]

export default function SaleFolderPage() {
  const t = useT('dealroom')
  const [naming, setNaming] = useState(false)
  const query = useApi(dealroomApi.folders, { live: ['dealroom'] })
  const add = (
    <Button size="lg" icon={<Plus className="size-5" aria-hidden />} onClick={() => setNaming(true)}>
      {t('new')}
    </Button>
  )
  return (
    <>
      <PageHeader title={t('title')} intro={t('intro')} actions={add} />
      <QueryView query={query}>
        {(folders) =>
          folders.length === 0 ? (
            <EmptyState title={t('empty')} body={t('empty_body')} action={add} />
          ) : (
            <div className="grid gap-4">
              {folders.map((folder) => (
                <Folder key={folder.id} folder={folder} />
              ))}
            </div>
          )
        }
      </QueryView>
      {naming && <NameDialog onClose={() => setNaming(false)} />}
    </>
  )
}

function Problem({ error }: { error: unknown }) {
  const errorText = useErrorText('dealroom')
  return error ? (
    <p role="alert" className="text-danger">
      {errorText(error)}
    </p>
  ) : null
}

function NameDialog({ onClose }: { onClose: () => void }) {
  const t = useT('dealroom')
  const [name, setName] = useState('')
  const save = useAction(dealroomApi.createFolder, { refreshes: changes, onDone: onClose })
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('new')}
      footer={
        <Button busy={save.isPending} disabled={!name.trim()} onClick={() => save.mutate({ body: { name } })}>
          {t('create')}
        </Button>
      }
    >
      <TextField
        label={t('name')}
        hint={t('name_hint')}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <Problem error={save.error} />
    </Dialog>
  )
}

function Folder({ folder }: { folder: DealFolder }) {
  const t = useT('dealroom')
  const format = useFormat()
  const [dialog, setDialog] = useState<'document' | 'seal' | 'link' | null>(null)
  const remove = useAction(dealroomApi.removeDocument, { refreshes: changes })
  const end = useAction(dealroomApi.endLink, { refreshes: changes })
  const sealed = folder.sealedAt !== null
  return (
    <section aria-label={folder.name} className="grid gap-4 rounded-card border border-line bg-surface p-5">
      <header className="flex flex-wrap items-center gap-3">
        <h2 className="me-auto text-lg font-semibold">
          <bdi>{folder.name}</bdi>
        </h2>
        <Badge tone={sealed ? 'good' : 'warn'}>
          {sealed ? t('sealed_on', { date: format.date(folder.sealedAt as string) }) : t('draft')}
        </Badge>
      </header>
      <div>
        <h3 className="mb-1 font-semibold">{t('documents')}</h3>
        {folder.documents.length === 0 ? (
          <p className="text-ink-soft">{t('no_documents')}</p>
        ) : (
          <ul className="grid gap-1">
            {folder.documents.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-3">
                <a href={fileUrl(d.fileId)} target="_blank" rel="noreferrer" className="me-auto underline">
                  <bdi>{d.title}</bdi>
                </a>
                <span className="text-sm text-ink-soft">{t(`kind.${d.kind}`)}</span>
                {!sealed && (
                  <Button variant="quiet" size="sm" onClick={() => remove.mutate({ params: { id: d.id } })}>
                    {t('remove')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      {!sealed && (
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setDialog('document')}>
            {t('add_document')}
          </Button>
          <Button onClick={() => setDialog('seal')}>{t('seal')}</Button>
        </div>
      )}
      {sealed && (
        <>
          <p className="text-sm break-all text-ink-soft">{t('digest', { digest: folder.digest ?? '' })}</p>
          <div>
            <h3 className="mb-1 font-semibold">{t('readers')}</h3>
            <ul className="grid gap-2">
              {folder.links.map((link) => (
                <li key={link.id} className="rounded-control border border-line p-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <strong className="me-auto">
                      <bdi>{link.who}</bdi>
                    </strong>
                    <Badge tone={link.open ? 'good' : 'neutral'}>
                      {link.open ? t('ends', { date: format.date(link.endsAt) }) : t('ended')}
                    </Badge>
                    {link.open && (
                      <Button
                        variant="secondary"
                        size="sm"
                        aria-label={t('end_for', { who: link.who })}
                        onClick={() => end.mutate({ params: { id: link.id } })}
                      >
                        {t('end')}
                      </Button>
                    )}
                  </div>
                  {link.openings.length === 0 ? (
                    <p className="text-sm text-ink-soft">{t('not_opened')}</p>
                  ) : (
                    <ul className="mt-1 text-sm text-ink-soft">
                      {link.openings.slice(0, 20).map((o, i) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: a record that is only ever read
                        <li key={i}>
                          <bdi>{format.dateTime(o.at)}</bdi> ·{' '}
                          <bdi>{o.documentTitle || t('opened_folder')}</bdi>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          </div>
          <div>
            <Button onClick={() => setDialog('link')}>{t('new_link')}</Button>
          </div>
        </>
      )}
      <Problem error={remove.error ?? end.error} />
      {dialog === 'document' && <DocumentDialog folder={folder} onClose={() => setDialog(null)} />}
      {dialog === 'seal' && <SealDialog folder={folder} onClose={() => setDialog(null)} />}
      {dialog === 'link' && <LinkDialog folder={folder} onClose={() => setDialog(null)} />}
    </section>
  )
}

function DocumentDialog({ folder, onClose }: { folder: DealFolder; onClose: () => void }) {
  const t = useT('dealroom')
  const [title, setTitle] = useState('')
  const [kind, setKind] = useState<(typeof DEAL_DOCUMENT_KINDS)[number]>('contract')
  const [files, setFiles] = useState<string[]>([])
  const save = useAction(dealroomApi.addDocument, { refreshes: changes, onDone: onClose })
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('add_document')}
      footer={
        <Button
          busy={save.isPending}
          disabled={!title.trim() || files.length === 0}
          onClick={() =>
            save.mutate({ params: { id: folder.id }, body: { title, kind, fileId: files.at(-1) as string } })
          }
        >
          {t('save')}
        </Button>
      }
    >
      <div className="grid gap-3">
        <TextField label={t('document_title')} value={title} onChange={(e) => setTitle(e.target.value)} />
        <SelectField
          label={t('document_kind')}
          value={kind}
          onChange={(e) => setKind(e.target.value as typeof kind)}
          options={DEAL_DOCUMENT_KINDS.map((k) => ({ value: k, label: t(`kind.${k}`) }))}
        />
        <FilePicker label={t('file')} value={files} onChange={setFiles} />
        <Problem error={save.error} />
      </div>
    </Dialog>
  )
}

function SealDialog({ folder, onClose }: { folder: DealFolder; onClose: () => void }) {
  const t = useT('dealroom')
  const save = useAction(dealroomApi.seal, { refreshes: changes, onDone: onClose })
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('seal')}
      description={folder.name}
      footer={
        <Button busy={save.isPending} onClick={() => save.mutate({ params: { id: folder.id } })}>
          {t('seal_now')}
        </Button>
      }
    >
      <p>{t('seal_explain')}</p>
      <Problem error={save.error} />
    </Dialog>
  )
}

function LinkDialog({ folder, onClose }: { folder: DealFolder; onClose: () => void }) {
  const t = useT('dealroom')
  const [who, setWho] = useState('')
  const [days, setDays] = useState('14')
  const [url, setUrl] = useState('')
  const [copied, setCopied] = useState(false)
  const save = useAction(dealroomApi.createLink, { refreshes: changes, onDone: (r) => setUrl(r.url) })
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('new_link')}
      footer={
        url ? (
          <Button
            onClick={() => {
              void navigator.clipboard.writeText(url).then(() => setCopied(true))
            }}
          >
            {copied ? t('copied') : t('copy')}
          </Button>
        ) : (
          <Button
            busy={save.isPending}
            disabled={!who.trim() || !(Number(days) >= 1 && Number(days) <= 180)}
            onClick={() => save.mutate({ params: { id: folder.id }, body: { who, days: Number(days) } })}
          >
            {t('make_link')}
          </Button>
        )
      }
    >
      {url ? (
        <div className="grid gap-2">
          <p>{t('link_once')}</p>
          <TextField label={t('link')} readOnly value={url} dir="ltr" onFocus={(e) => e.target.select()} />
        </div>
      ) : (
        <div className="grid gap-3">
          <TextField
            label={t('who')}
            hint={t('who_hint')}
            value={who}
            onChange={(e) => setWho(e.target.value)}
          />
          <TextField
            label={t('days')}
            type="number"
            min={1}
            max={180}
            value={days}
            onChange={(e) => setDays(e.target.value)}
          />
        </div>
      )}
      <Problem error={save.error} />
    </Dialog>
  )
}
