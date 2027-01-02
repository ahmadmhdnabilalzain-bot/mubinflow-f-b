import { WALL_SEEN, type WallSeen, type WallState, type WallThing, wallApi } from '@mubinflow/contracts'
import { Camera, Plus } from 'lucide-react'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { FilePicker, useText } from '@/features/compliance/common'
import { useAction, useApi } from '@/shared/api'
import { fileUrl } from '@/shared/api/client'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Dialog,
  LinkButton,
  PageHeader,
  PrintButton,
  QueryView,
  TextArea,
  TextField,
  useErrorText,
} from '@/shared/ui'

const TONE = {
  problem: 'danger',
  expired: 'danger',
  renewed: 'warn',
  never: 'warn',
  long_ago: 'warn',
  ok: 'good',
  off: 'neutral',
} as const satisfies Record<WallState, string>

export default function WalkPage() {
  const t = useT('compliance')
  const { can } = useSession()
  const [checking, setChecking] = useState<WallThing | null>(null)
  const [adding, setAdding] = useState(false)
  const query = useApi(wallApi.wall, { live: ['compliance'] })
  return (
    <>
      <PageHeader
        title={t('walk.title')}
        intro={t('walk.intro')}
        actions={
          <>
            <PrintButton />
            {can('compliance.manage') && (
              <Button
                variant="secondary"
                icon={<Plus className="size-4" aria-hidden />}
                onClick={() => setAdding(true)}
              >
                {t('walk.add')}
              </Button>
            )}
          </>
        }
      />
      <QueryView query={query}>
        {(wall) => (
          <>
            <p role="status" className="mb-4 text-lg font-semibold">
              {wall.openCount === 0 ? t('walk.all_good') : t('walk.open', { count: wall.openCount })}
            </p>
            <ul className="grid gap-3">
              {wall.things.map((thing) => (
                <Thing key={thing.key} thing={thing} onCheck={() => setChecking(thing)} />
              ))}
            </ul>
          </>
        )}
      </QueryView>
      {checking && <CheckDialog thing={checking} onClose={() => setChecking(null)} />}
      {adding && <AddDialog onClose={() => setAdding(false)} />}
    </>
  )
}

function Thing({ thing, onCheck }: { thing: WallThing; onCheck: () => void }) {
  const t = useT('compliance')
  const text = useText()
  const format = useFormat()
  const { can } = useSession()
  const need = useAction(wallApi.need, { refreshes: [wallApi.wall] })
  const [reason, setReason] = useState<string | null>(null)
  const title = text(thing.title)
  return (
    <li className="rounded-card border border-line bg-surface p-4">
      <div className="flex flex-wrap items-start gap-3">
        <div className="me-auto min-w-0">
          <h2 className="font-semibold">{title}</h2>
          <p className="text-sm text-ink-soft">
            {[
              t(`walk.kind.${thing.kind}`),
              thing.number && t('walk.number', { number: thing.number }),
              thing.expiresOn && t('walk.valid_to', { date: format.date(thing.expiresOn) }),
              thing.last && t('walk.looked', { name: thing.last.byName, date: format.date(thing.last.at) }),
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          {thing.unsure && thing.state !== 'off' && (
            <p className="text-sm text-ink-soft">{t('walk.unsure')}</p>
          )}
          {thing.last?.note && <p className="text-sm">{thing.last.note}</p>}
          {thing.notNeededReason && (
            <p className="text-sm">{t('walk.not_needed_because', { reason: thing.notNeededReason })}</p>
          )}
        </div>
        <Badge tone={TONE[thing.state]}>{t(`walk.state.${thing.state}`)}</Badge>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2 print:hidden">
        {thing.state !== 'off' && (
          <Button
            size="lg"
            variant={thing.state === 'ok' ? 'secondary' : 'primary'}
            icon={<Camera className="size-5" aria-hidden />}
            aria-label={t('walk.look_at', { name: title })}
            onClick={onCheck}
          >
            {t('walk.look')}
          </Button>
        )}
        {thing.last?.photoId && (
          <a
            href={fileUrl(thing.last.photoId)}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-14 items-center px-3 underline"
          >
            {t('walk.photo')}
          </a>
        )}
        {thing.print && (
          <LinkButton to={`/print/sign/${thing.print}`} variant="secondary">
            {t('sign.print')}
          </LinkButton>
        )}
        {can('compliance.manage') &&
          (thing.state === 'off' ? (
            <Button
              variant="quiet"
              busy={need.isPending}
              onClick={() => need.mutate({ body: { key: thing.key, notNeededReason: null } })}
            >
              {t('walk.needed_again')}
            </Button>
          ) : (
            <Button variant="quiet" onClick={() => setReason('')}>
              {t('walk.not_needed')}
            </Button>
          ))}
      </div>
      {reason !== null && (
        <Dialog
          open
          onClose={() => setReason(null)}
          title={t('walk.not_needed')}
          description={title}
          footer={
            <Button
              busy={need.isPending}
              disabled={!reason.trim()}
              onClick={() =>
                need.mutate(
                  { body: { key: thing.key, notNeededReason: reason } },
                  { onSuccess: () => setReason(null) },
                )
              }
            >
              {t('walk.save')}
            </Button>
          }
        >
          <TextField label={t('walk.why')} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Dialog>
      )}
    </li>
  )
}

function CheckDialog({ thing, onClose }: { thing: WallThing; onClose: () => void }) {
  const t = useT('compliance')
  const text = useText()
  const errorText = useErrorText('compliance')
  const [photos, setPhotos] = useState<string[]>([])
  const [note, setNote] = useState('')
  const save = useAction(wallApi.check, { refreshes: [wallApi.wall], onDone: onClose })
  const record = (seen: WallSeen) =>
    save.mutate({ body: { key: thing.key, seen, photoId: photos.at(-1) ?? null, note } })
  return (
    <Dialog open onClose={onClose} title={text(thing.title)} description={t('walk.how')}>
      <div className="grid gap-3">
        <FilePicker label={t('walk.take_photo')} value={photos} onChange={setPhotos} large />
        <TextArea label={t('check.note')} value={note} onChange={(e) => setNote(e.target.value)} />
        <div className="grid gap-2 sm:grid-cols-2">
          {WALL_SEEN.map((seen) => (
            <Button
              key={seen}
              size="lg"
              variant={seen === 'ok' ? 'primary' : 'secondary'}
              busy={save.isPending && save.variables?.body?.seen === seen}
              disabled={save.isPending || (seen === 'ok' && photos.length === 0)}
              onClick={() => record(seen)}
            >
              {t(`walk.seen.${seen}`)}
            </Button>
          ))}
        </div>
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
      </div>
    </Dialog>
  )
}

function AddDialog({ onClose }: { onClose: () => void }) {
  const t = useT('compliance')
  const errorText = useErrorText('compliance')
  const [title, setTitle] = useState('')
  const add = useAction(wallApi.add, { refreshes: [wallApi.wall], onDone: onClose })
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('walk.add')}
      footer={
        <Button busy={add.isPending} disabled={!title.trim()} onClick={() => add.mutate({ body: { title } })}>
          {t('walk.save')}
        </Button>
      }
    >
      <TextField label={t('walk.own_name')} value={title} onChange={(e) => setTitle(e.target.value)} />
      {add.error && (
        <p role="alert" className="text-danger">
          {errorText(add.error)}
        </p>
      )}
    </Dialog>
  )
}
