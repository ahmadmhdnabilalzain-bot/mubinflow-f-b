import {
  ANNOUNCEMENT_LANGUAGES,
  type Announcement,
  type AnnouncementLanguage,
  JOBS,
  type Job,
  peopleApi,
} from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { Plus, X } from 'lucide-react'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { AnnouncementBody, textFor } from '@/features/people/announcements'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  ConfirmDialog,
  Dialog,
  EmptyState,
  IconButton,
  PageHeader,
  QueryView,
  SelectField,
  Table,
  TextArea,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

const REFRESH = [peopleApi.listAnnouncements]

export default function AnnouncementsPage() {
  const t = useT('people')
  const { lang } = useI18n()
  const localName = useLocalName()
  const format = useFormat()
  const { me } = useSession()
  const items = useApi(peopleApi.listAnnouncements, { live: ['people.announcements'] })
  const [writing, setWriting] = useState(false)
  const [open, setOpen] = useState<Announcement | null>(null)
  const audience = (a: Announcement) => {
    const branch = me.branches.find((b) => b.id === a.branchId)
    const where = branch ? localName(branch) : t('news.everyBranch')
    return a.job ? `${where} · ${t(`job.${a.job}`)}` : where
  }
  const write = (
    <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setWriting(true)}>
      {t('news.write')}
    </Button>
  )
  return (
    <>
      <PageHeader title={t('news.title')} intro={t('news.intro')} actions={write} />
      <QueryView query={items}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState title={t('news.empty')} body={t('news.emptyBody')} action={write} />
          ) : (
            <Table
              caption={t('news.title')}
              rows={rows}
              rowKey={(a) => a.id}
              onOpen={setOpen}
              columns={[
                { key: 'title', header: t('news.subject'), cell: (a) => textFor(a.texts, lang).title },
                { key: 'who', header: t('news.to'), cell: audience, optional: true },
                { key: 'at', header: t('news.sent'), cell: (a) => format.date(a.at), optional: true },
                {
                  key: 'read',
                  header: t('news.readBy'),
                  cell: (a) =>
                    a.withdrawn ? (
                      <Badge>{t('news.withdrawn')}</Badge>
                    ) : (
                      <Badge tone={a.read === a.audience ? 'good' : 'warn'}>
                        {t('news.readCount', { read: a.read, total: a.audience })}
                      </Badge>
                    ),
                },
              ]}
            />
          )
        }
      </QueryView>
      {writing && <Compose onClose={() => setWriting(false)} />}
      {open && <Details item={open} onClose={() => setOpen(null)} />}
    </>
  )
}

/** The box is written in that language's direction; its label stays in the screen's. */
const written = (lang: AnnouncementLanguage) => ({
  lang,
  dir: lang === 'ar' || lang === 'ur' ? ('rtl' as const) : ('ltr' as const),
})

interface Draft {
  lang: AnnouncementLanguage
  title: string
  body: string
}

function Compose({ onClose }: { onClose: () => void }) {
  const t = useT('people')
  const localName = useLocalName()
  const errorText = useErrorText('people')
  const toast = useToast()
  const { me, can, branch } = useSession()
  const [id] = useState(newId)
  const [texts, setTexts] = useState<Draft[]>([
    { lang: 'en', title: '', body: '' },
    { lang: 'ar', title: '', body: '' },
  ])
  const [branchId, setBranch] = useState<string>(can('people.announce') ? '' : branch.id)
  const [job, setJob] = useState('')
  const publish = useAction(peopleApi.publishAnnouncement, {
    refreshes: REFRESH,
    onDone: () => {
      toast('done', t('news.sentDone'))
      onClose()
    },
  })
  const filled = texts.filter((x) => x.title.trim() && x.body.trim())
  const half = texts.some((x) => !x.title.trim() !== !x.body.trim())
  const change = (lang: AnnouncementLanguage, next: Partial<Draft>) =>
    setTexts(texts.map((x) => (x.lang === lang ? { ...x, ...next } : x)))
  const unused = ANNOUNCEMENT_LANGUAGES.filter((l) => !texts.some((x) => x.lang === l))
  return (
    <Dialog
      open
      kind="panel"
      onClose={onClose}
      title={t('news.write')}
      description={t('news.writeHint')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          <Button
            busy={publish.isPending}
            disabled={filled.length === 0 || half}
            onClick={() =>
              publish.mutate({
                params: { id },
                body: { texts: filled, branchId: branchId || null, job: (job || null) as Job | null },
              })
            }
          >
            {t('news.send')}
          </Button>
        </>
      }
    >
      <div className="grid gap-5">
        {publish.error && (
          <p role="alert" className="text-danger">
            {errorText(publish.error)}
          </p>
        )}
        <div className="grid grid-cols-2 gap-3">
          <SelectField
            label={t('news.branch')}
            value={branchId}
            onChange={(e) => setBranch(e.target.value)}
            options={[
              ...(can('people.announce') ? [{ value: '', label: t('news.everyBranch') }] : []),
              ...me.branches.map((b) => ({ value: b.id, label: localName(b) })),
            ]}
          />
          <SelectField
            label={t('staff.job')}
            value={job}
            onChange={(e) => setJob(e.target.value)}
            options={[
              { value: '', label: t('news.everyJob') },
              ...JOBS.map((j) => ({ value: j, label: t(`job.${j}`) })),
            ]}
          />
        </div>
        {texts.map((x) => (
          <fieldset key={x.lang} className="grid gap-3 rounded-card border border-line p-3">
            <legend className="px-1 font-medium">{t(`news.lang.${x.lang}`)}</legend>
            <TextField
              label={t('news.subjectIn', { language: t(`news.lang.${x.lang}`) })}
              maxLength={120}
              value={x.title}
              onChange={(e) => change(x.lang, { title: e.target.value })}
              {...written(x.lang)}
            />
            <TextArea
              label={t('news.textIn', { language: t(`news.lang.${x.lang}`) })}
              maxLength={2000}
              rows={4}
              value={x.body}
              onChange={(e) => change(x.lang, { body: e.target.value })}
              {...written(x.lang)}
            />
            {texts.length > 1 && (
              <div className="flex justify-end">
                <IconButton
                  label={t('news.removeLanguage', { language: t(`news.lang.${x.lang}`) })}
                  size="sm"
                  onClick={() => setTexts(texts.filter((y) => y.lang !== x.lang))}
                >
                  <X className="size-4" aria-hidden />
                </IconButton>
              </div>
            )}
          </fieldset>
        ))}
        {unused.length > 0 && (
          <SelectField
            label={t('news.addLanguage')}
            value=""
            placeholder={t('news.chooseLanguage')}
            onChange={(e) =>
              e.target.value &&
              setTexts([...texts, { lang: e.target.value as AnnouncementLanguage, title: '', body: '' }])
            }
            options={unused.map((l) => ({ value: l, label: t(`news.lang.${l}`) }))}
          />
        )}
        {half && <p className="text-warn">{t('news.half')}</p>}
      </div>
    </Dialog>
  )
}

function Details({ item, onClose }: { item: Announcement; onClose: () => void }) {
  const t = useT('people')
  const localName = useLocalName()
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('people')
  const readers = useApi(peopleApi.announcementReaders, {
    params: { id: item.id },
    live: ['people.announcements'],
  })
  const [asking, setAsking] = useState(false)
  const withdraw = useAction(peopleApi.withdrawAnnouncement, {
    refreshes: REFRESH,
    onDone: () => {
      toast('done', t('news.withdrawnDone'))
      onClose()
    },
  })
  const takeBack = () =>
    withdraw.mutate({ params: { id: item.id } }, { onError: (e) => toast('error', errorText(e)) })
  return (
    <Dialog
      open
      kind="panel"
      onClose={onClose}
      title={t('news.details')}
      description={`${item.by} · ${format.date(item.at)}`}
      footer={
        !item.withdrawn && (
          <Button variant="secondary" onClick={() => setAsking(true)}>
            {t('news.withdraw')}
          </Button>
        )
      }
    >
      <div className="grid gap-5">
        <AnnouncementBody texts={item.texts} />
        <QueryView query={readers}>
          {(data) => (
            <div className="grid gap-4 sm:grid-cols-2">
              <section>
                <h3 className="font-semibold">{t('news.notRead', { count: data.unread.length })}</h3>
                <ul className="mt-2 grid gap-1">
                  {data.unread.map((p) => (
                    <li key={p.id}>{localName(p)}</li>
                  ))}
                </ul>
              </section>
              <section>
                <h3 className="font-semibold">{t('news.hasRead', { count: data.read.length })}</h3>
                <ul className="mt-2 grid gap-1">
                  {data.read.map((p) => (
                    <li key={p.id}>
                      {localName(p)} <span className="text-sm text-ink-soft">{format.date(p.at)}</span>
                    </li>
                  ))}
                </ul>
              </section>
            </div>
          )}
        </QueryView>
      </div>
      <ConfirmDialog
        open={asking}
        onClose={() => setAsking(false)}
        title={t('news.withdraw')}
        body={t('news.withdrawBody')}
        action={t('news.withdraw')}
        busy={withdraw.isPending}
        onConfirm={takeBack}
      />
    </Dialog>
  )
}
