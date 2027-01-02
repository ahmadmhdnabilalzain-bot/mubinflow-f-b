import { type FoundGuest, type FoundItem, floorApi, foundApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { Camera } from 'lucide-react'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { PosHeader } from '@/features/ordering/pos-header.tsx'
import { fileUrl, uploadFile, useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Button,
  Card,
  Dialog,
  EmptyState,
  QueryView,
  ScreenBody,
  SelectField,
  Tabs,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

/** What guests left behind: written down with a photo, and the ones who sat there asked. */
export default function LostPage() {
  const t = useT('ordering')
  const [show, setShow] = useState<'kept' | 'done'>('kept')
  const [adding, setAdding] = useState(false)
  const list = useApi(foundApi.list, { query: { show }, live: ['ordering.found'] })
  const add = (
    <Button size="lg" onClick={() => setAdding(true)}>
      {t('found.add')}
    </Button>
  )
  return (
    <>
      <PosHeader title={t('found.title')} />
      <ScreenBody className="p-4">
        <div className="mb-4 grid max-w-2xl">{add}</div>
        <Tabs
          value={show}
          onChange={(v) => setShow(v as 'kept' | 'done')}
          tabs={(['kept', 'done'] as const).map((key) => ({
            key,
            label: t(`found.${key}`),
            content: (
              <QueryView query={list}>
                {({ items }) =>
                  items.length === 0 ? (
                    <EmptyState title={t(`found.empty_${key}`)} body={t('found.empty_hint')} />
                  ) : (
                    <div className="grid max-w-2xl gap-3">
                      {items.map((item) => (
                        <Found key={item.id} item={item} />
                      ))}
                    </div>
                  )
                }
              </QueryView>
            ),
          }))}
        />
        {adding && <AddFound onClose={() => setAdding(false)} />}
      </ScreenBody>
    </>
  )
}

function Found({ item }: { item: FoundItem }) {
  const t = useT('ordering')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('ordering')
  const { can } = useSession()
  const [looking, setLooking] = useState(false)
  const [note, setNote] = useState('')
  const close = useAction(foundApi.close, {
    refreshes: [foundApi.list],
    onDone: () => toast('done', t('common:saved')),
  })
  const where = item.tableName ? t('found.table', { table: item.tableName }) : (item.place ?? '')
  return (
    <Card title={item.what}>
      <div className="grid gap-3">
        {item.photoFileId && (
          <img
            src={fileUrl(item.photoFileId, 640)}
            alt={item.what}
            className="max-h-48 rounded-control object-contain"
          />
        )}
        <p>
          {where} · {format.dateTime(item.foundAt)} · {item.foundBy}
        </p>
        {item.askedAt && (
          <p className="text-ink-soft">
            {t('found.asked_by', { name: item.askedBy ?? '', at: format.dateTime(item.askedAt) })}
          </p>
        )}
        {item.status !== 'kept' ? (
          <p className="font-medium">
            {[t(`found.status.${item.status}`), item.note, item.closedAt && format.dateTime(item.closedAt)]
              .filter(Boolean)
              .join(' · ')}
          </p>
        ) : (
          <>
            {item.tableId && can('guests.find') && (
              <>
                <Button
                  size="lg"
                  variant="secondary"
                  aria-expanded={looking}
                  onClick={() => setLooking(!looking)}
                >
                  {t('found.who')}
                </Button>
                {looking && <Who item={item} />}
              </>
            )}
            <TextField
              label={t('found.note')}
              value={note}
              maxLength={200}
              onChange={(e) => setNote(e.target.value)}
            />
            <div className="flex flex-wrap gap-2">
              {(['returned', 'disposed'] as const).map((status) => (
                <Button
                  key={status}
                  size="lg"
                  variant="secondary"
                  busy={close.isPending}
                  onClick={() => close.mutate({ params: { id: item.id }, body: { status, note } })}
                >
                  {t(`found.to_${status}`)}
                </Button>
              ))}
            </div>
          </>
        )}
        {close.error && (
          <p role="alert" className="text-danger">
            {errorText(close.error)}
          </p>
        )}
      </div>
    </Card>
  )
}

/** Opens the staff member's own WhatsApp with the words written: nothing is sent by the system. */
const askAddress = (phone: string, text: string) =>
  `https://wa.me/${phone.replace(/\D/g, '')}?text=${encodeURIComponent(text)}`

const ASK = {
  en: (what: string) =>
    `Hello. We found something after your visit: ${what}. Is it yours? We are keeping it for you.`,
  ar: (what: string) => `مرحباً. وجدنا غرضاً بعد زيارتك: ${what}. هل هو لك؟ نحتفظ به لك.`,
}

function Who({ item }: { item: FoundItem }) {
  const t = useT('ordering')
  const format = useFormat()
  const who = useApi(foundApi.who, { params: { id: item.id } })
  const asked = useAction(foundApi.asked, { refreshes: [foundApi.list] })
  const time = (g: FoundGuest) => [format.time(g.from), g.to && format.time(g.to)].filter(Boolean).join(' – ')
  return (
    <QueryView query={who}>
      {({ guests }) =>
        guests.length === 0 ? (
          <p>{t('found.nobody')}</p>
        ) : (
          <ul className="grid gap-2">
            {guests.map((g) => (
              <li key={g.orderId} className="grid gap-2 rounded-control border border-line p-3">
                <p className="font-medium">
                  <bdi>{g.name ?? t('found.no_name')}</bdi> · <span className="num">{time(g)}</span> ·{' '}
                  {t('found.order', { number: g.orderNumber })}
                  {g.waiterName && ` · ${g.waiterName}`}
                </p>
                {g.phone ? (
                  <div className="flex flex-wrap gap-2">
                    <a
                      className="inline-flex min-h-14 items-center rounded-control border border-brand px-4 font-semibold"
                      href={askAddress(g.phone, ASK[g.language](item.what))}
                      target="_blank"
                      rel="noreferrer"
                      onClick={() => asked.mutate({ params: { id: item.id }, body: { orderId: g.orderId } })}
                    >
                      {t('found.ask')}
                    </a>
                    <a
                      className="inline-flex min-h-14 items-center rounded-control border border-line px-4"
                      href={`tel:${g.phone}`}
                      dir="ltr"
                    >
                      {g.phone}
                    </a>
                  </div>
                ) : (
                  <p className="text-ink-soft">{t('found.no_phone')}</p>
                )}
              </li>
            ))}
          </ul>
        )
      }
    </QueryView>
  )
}

function AddFound({ onClose }: { onClose: () => void }) {
  const t = useT('ordering')
  const toast = useToast()
  const errorText = useErrorText('ordering')
  const tables = useApi(floorApi.listTables)
  const [id] = useState(newId)
  const [what, setWhat] = useState('')
  const [tableId, setTableId] = useState('')
  const [place, setPlace] = useState('')
  const [photo, setPhoto] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const log = useAction(foundApi.log, {
    refreshes: [foundApi.list],
    onDone: () => {
      toast('done', t('common:saved'))
      onClose()
    },
  })
  const take = async (file: File | undefined) => {
    if (!file) return
    setBusy(true)
    try {
      setPhoto((await uploadFile(file)).id)
    } catch (error) {
      toast('error', errorText(error))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('found.add')}
      footer={
        <Button
          size="lg"
          busy={log.isPending || busy}
          disabled={what.trim().length < 2 || (!tableId && !place.trim())}
          onClick={() =>
            log.mutate({
              body: { id, what, tableId: tableId || null, place: place.trim() || null, photoFileId: photo },
            })
          }
        >
          {t('found.save')}
        </Button>
      }
    >
      <div className="grid gap-4">
        <TextField
          label={t('found.what')}
          value={what}
          maxLength={120}
          onChange={(e) => setWhat(e.target.value)}
        />
        <SelectField
          label={t('found.where_table')}
          value={tableId}
          onChange={(e) => setTableId(e.target.value)}
          options={[
            { value: '', label: t('found.not_at_table') },
            ...(tables.data ?? []).map((table) => ({ value: table.id, label: table.name })),
          ]}
        />
        {!tableId && (
          <TextField
            label={t('found.place')}
            value={place}
            maxLength={120}
            onChange={(e) => setPlace(e.target.value)}
          />
        )}
        <label className="inline-flex min-h-14 cursor-pointer items-center justify-center gap-2 rounded-control border border-line font-medium focus-within:outline-3 focus-within:outline-brand">
          <Camera className="size-5" aria-hidden />
          {t(photo ? 'found.photo_taken' : 'found.photo')}
          <input
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            onChange={(e) => void take(e.target.files?.[0])}
          />
        </label>
        {photo && (
          <img
            src={fileUrl(photo, 320)}
            alt={t('found.photo_taken')}
            className="max-h-40 rounded-control object-contain"
          />
        )}
        {log.error && (
          <p role="alert" className="text-danger">
            {errorText(log.error)}
          </p>
        )}
      </div>
    </Dialog>
  )
}
