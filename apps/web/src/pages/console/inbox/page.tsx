import { inboxApi, syncApi, ThreadFilter, type ThreadSummary } from '@mubinflow/contracts'
import { CloudOff, PhoneMissed, UserRound } from 'lucide-react'
import { useDeferredValue, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useSession } from '@/entities/session'
import { CallEntry } from '@/features/inbox/call-entry'
import { LIVE, Phone, useWhen } from '@/features/inbox/common'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { cx } from '@/shared/lib/cx'
import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  LinkButton,
  PageHeader,
  QueryView,
  TextField,
  useErrorText,
} from '@/shared/ui'
import { Conversation } from './conversation.tsx'

export default function InboxPage() {
  const t = useT('inbox')
  const { can } = useSession()
  const [search, setSearch] = useSearchParams()
  const opened = search.get('thread')
  const [show, setShow] = useState<ThreadFilter>('open')
  const [q, setQ] = useState('')
  const typed = useDeferredValue(q.trim())
  const [writing, setWriting] = useState(false)
  const list = useApi(inboxApi.threads, {
    query: { show, ...(typed ? { q: typed } : {}) },
    live: LIVE,
    keepPrevious: true,
  })
  const link = useApi(syncApi.link, { live: ['sync'] })
  const open = (id: string | null) => setSearch(id ? { thread: id } : {})
  const connected = list.data && (list.data.channels.whatsapp || list.data.channels.sms)
  return (
    <>
      <PageHeader
        title={t('title')}
        intro={t('intro')}
        actions={
          <>
            {can('inbox.calls') && <CallEntry />}
            {can('inbox.reply') && <Button onClick={() => setWriting(true)}>{t('new_message')}</Button>}
          </>
        }
      />
      {link.data?.state === 'live' && !link.data.online && (
        <p
          role="status"
          className="mb-4 flex items-center gap-2 rounded-control bg-warn-soft px-4 py-3 text-warn"
        >
          <CloudOff className="size-5 shrink-0" aria-hidden />
          {t('offline')}
        </p>
      )}
      {list.data && !connected && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-control bg-info-soft px-4 py-3">
          <p className="text-info">{t('not_connected')}</p>
          {can('inbox.settings') && (
            <LinkButton to="/settings/messages" variant="secondary">
              {t('connect')}
            </LinkButton>
          )}
        </div>
      )}
      <div className="grid items-start gap-4 lg:grid-cols-[21rem_1fr]">
        <section
          aria-label={t('conversations')}
          className={cx('grid min-w-0 gap-3', opened && 'hidden lg:grid')}
        >
          <TextField label={t('search')} type="search" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="flex flex-wrap gap-2">
            {ThreadFilter.options.map((f) => (
              <button
                key={f}
                type="button"
                aria-pressed={show === f}
                onClick={() => setShow(f)}
                className={cx(
                  'min-h-10 rounded-full border px-4 text-sm font-medium',
                  show === f
                    ? 'border-brand bg-brand text-on-brand'
                    : 'border-line bg-surface hover:bg-sunken',
                )}
              >
                {t(`show.${f}`)}
                {f === 'open' && list.data ? ` (${list.data.open})` : ''}
                {f === 'missed' && list.data?.missed ? ` (${list.data.missed})` : ''}
              </button>
            ))}
          </div>
          <QueryView query={list}>
            {({ items }) =>
              items.length === 0 ? (
                <EmptyState
                  title={t(`empty.${typed ? 'search' : show}`)}
                  body={show === 'open' ? t('empty.open_body') : ''}
                />
              ) : (
                <ul className="grid gap-2">
                  {items.map((item) => (
                    <Row
                      key={item.id}
                      thread={item}
                      active={item.id === opened}
                      onOpen={() => open(item.id)}
                    />
                  ))}
                </ul>
              )
            }
          </QueryView>
        </section>
        <div className={cx('min-w-0', !opened && 'hidden lg:block')}>
          {opened ? (
            <Conversation key={opened} id={opened} onBack={() => open(null)} />
          ) : (
            <EmptyState title={t('pick')} />
          )}
        </div>
      </div>
      {writing && (
        <NewMessage
          onClose={() => setWriting(false)}
          onOpen={(id) => {
            setWriting(false)
            open(id)
          }}
        />
      )}
    </>
  )
}

function Row({ thread, active, onOpen }: { thread: ThreadSummary; active: boolean; onOpen: () => void }) {
  const t = useT('inbox')
  const when = useWhen()
  const preview = thread.lastChannel === 'call' ? t('a_call') : thread.lastText || t('a_file')
  return (
    <li>
      <button
        type="button"
        aria-current={active || undefined}
        onClick={onOpen}
        className={cx(
          'grid min-h-16 w-full gap-1 rounded-card border p-3 text-start',
          active ? 'border-brand bg-brand-soft' : 'border-line bg-surface hover:bg-sunken',
        )}
      >
        <span className="flex items-baseline justify-between gap-2">
          <span className={cx('truncate', thread.unread ? 'font-bold' : 'font-medium')}>
            {thread.name ? <bdi>{thread.name}</bdi> : <Phone number={thread.phone} />}
          </span>
          {thread.lastAt && <span className="shrink-0 text-xs text-ink-soft">{when(thread.lastAt)}</span>}
        </span>
        {thread.lastAt && (
          <span className="truncate text-sm text-ink-soft">
            {thread.lastDirection === 'note' && `${t('note')}: `}
            {thread.lastDirection === 'out' && `${t('us')}: `}
            <bdi>{preview}</bdi>
          </span>
        )}
        <span className="flex flex-wrap gap-1.5 empty:hidden">
          {thread.unread > 0 && <Badge tone="info">{t('unread', { count: thread.unread })}</Badge>}
          {thread.missedCall && (
            <Badge tone="warn">
              <PhoneMissed className="size-3.5" aria-hidden />
              {t('missed_call')}
            </Badge>
          )}
          {thread.needsPerson && (
            <Badge tone="warn">
              <UserRound className="size-3.5" aria-hidden />
              {t('needs_person')}
            </Badge>
          )}
          {thread.assigneeName && <Badge>{thread.assigneeName}</Badge>}
        </span>
      </button>
    </li>
  )
}

function NewMessage({ onClose, onOpen }: { onClose: () => void; onOpen: (id: string) => void }) {
  const t = useT('inbox')
  const errorText = useErrorText('inbox')
  const [phone, setPhone] = useState('')
  const [name, setName] = useState('')
  const start = useAction(inboxApi.start, { refreshes: [inboxApi.threads], onDone: (r) => onOpen(r.id) })
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('new_message')}
      size="sm"
      footer={
        <Button
          busy={start.isPending}
          disabled={!phone.trim()}
          onClick={() => start.mutate({ body: { phone, ...(name.trim() ? { name } : {}) } })}
        >
          {t('open_conversation')}
        </Button>
      }
    >
      <div className="grid gap-4">
        <TextField
          label={t('phone')}
          type="tel"
          dir="ltr"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
        />
        <TextField label={t('name_optional')} value={name} onChange={(e) => setName(e.target.value)} />
        {start.error && (
          <p role="alert" className="text-danger">
            {errorText(start.error)}
          </p>
        )}
      </div>
    </Dialog>
  )
}
