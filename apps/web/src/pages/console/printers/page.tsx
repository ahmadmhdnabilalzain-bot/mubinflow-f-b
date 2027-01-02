import {
  type Bridge,
  devicesApi,
  type Hardware,
  identityApi,
  type Peripheral,
  type ReceiptChoice,
} from '@mubinflow/contracts'
import { Monitor, Plus } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  Dialog,
  EmptyState,
  LinkButton,
  PageHeader,
  QueryView,
  SelectField,
  Table,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'
import { PeripheralForm } from './peripheral-form.tsx'

const TONE = {
  unknown: 'neutral',
  ok: 'good',
  paper_low: 'warn',
  no_paper: 'warn',
  cover_open: 'warn',
  offline: 'warn',
} as const

export default function PrintersPage() {
  const t = useT('devices')
  const hardware = useApi(devicesApi.hardware, { live: ['devices', 'identity'], every: 10_000 })
  const [editing, setEditing] = useState<Peripheral | 'new' | null>(null)
  const [connecting, setConnecting] = useState(false)
  return (
    <>
      <PageHeader
        title={t('title')}
        intro={t('intro')}
        actions={
          <>
            <LinkButton to="/display" variant="secondary" icon={<Monitor className="size-4" aria-hidden />}>
              {t('display.open')}
            </LinkButton>
            <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setEditing('new')}>
              {t('add')}
            </Button>
          </>
        }
      />
      <QueryView query={hardware}>
        {(data) => (
          <div className="grid gap-6">
            <Peripherals data={data} onEdit={setEditing} />
            <ReceiptChoices />
            <ScaleLabelRules />
            <RecentPages />
            <Bridges bridges={data.bridges} onConnect={() => setConnecting(true)} />
            {editing && (
              <PeripheralForm
                hardware={data}
                current={editing === 'new' ? null : editing}
                onClose={() => setEditing(null)}
              />
            )}
          </div>
        )}
      </QueryView>
      {connecting && <ConnectBridge onClose={() => setConnecting(false)} />}
    </>
  )
}

function Peripherals({ data, onEdit }: { data: Hardware; onEdit: (p: Peripheral | 'new') => void }) {
  const t = useT('devices')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('devices')
  const [removing, setRemoving] = useState<Peripheral | null>(null)
  const [drawer, setDrawer] = useState<Peripheral | null>(null)
  const refreshes = [devicesApi.hardware]
  const onError = (e: unknown) => toast('error', errorText(e))
  const test = useAction(devicesApi.testPeripheral, {
    refreshes,
    onDone: () => toast('done', t('test_sent')),
  })
  const remove = useAction(devicesApi.removePeripheral, { refreshes, onDone: () => setRemoving(null) })

  if (data.peripherals.length === 0) {
    return (
      <EmptyState
        title={t('empty')}
        body={t('empty_body')}
        action={<Button onClick={() => onEdit('new')}>{t('add')}</Button>}
      />
    )
  }
  return (
    <>
      <Table
        caption={t('list')}
        rows={data.peripherals}
        rowKey={(p) => p.id}
        columns={[
          {
            key: 'name',
            header: t('field.name'),
            cell: (p) => (
              <div>
                <p className="font-medium">{p.name}</p>
                <p className="text-sm text-ink-soft">
                  {t(`kind.${p.kind}`)} · <bdi dir="ltr">{p.address || t(`connection.${p.connection}`)}</bdi>
                </p>
              </div>
            ),
          },
          {
            key: 'status',
            header: t('status'),
            cell: (p) =>
              p.kind === 'printer' && p.connection === 'test' ? (
                <Badge tone="neutral">{t('status.practice')}</Badge>
              ) : (
                <Badge tone={TONE[p.status]}>{t(`status.${p.status}`)}</Badge>
              ),
          },
          {
            key: 'printed',
            header: t('printed'),
            optional: true,
            cell: (p) => (p.lastPrintedAt ? format.dateTime(p.lastPrintedAt) : '–'),
          },
          {
            key: 'actions',
            header: '',
            align: 'end',
            cell: (p) => (
              <div className="flex flex-wrap justify-end gap-1">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => test.mutate({ params: { id: p.id } }, { onError })}
                >
                  {t('test')}
                </Button>
                {p.drawer && (
                  <Button variant="quiet" size="sm" onClick={() => setDrawer(p)}>
                    {t('open_drawer')}
                  </Button>
                )}
                <Button variant="quiet" size="sm" onClick={() => onEdit(p)}>
                  {t('change')}
                </Button>
                <Button variant="quiet" size="sm" onClick={() => setRemoving(p)}>
                  {t('remove')}
                </Button>
              </div>
            ),
          },
        ]}
      />
      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        onConfirm={() => removing && remove.mutate({ params: { id: removing.id } }, { onError })}
        title={t('remove_title', { name: removing?.name ?? '' })}
        body={t('remove_body')}
        action={t('remove')}
        busy={remove.isPending}
      />
      {drawer && <OpenDrawer printer={drawer} onClose={() => setDrawer(null)} />}
    </>
  )
}

function OpenDrawer({ printer, onClose }: { printer: Peripheral; onClose: () => void }) {
  const t = useT('devices')
  const errorText = useErrorText('devices')
  const [reason, setReason] = useState('')
  const open = useAction(devicesApi.openDrawerTest, { onDone: onClose })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    open.mutate({ params: { id: printer.id }, body: { reason } })
  }
  return (
    <Dialog
      open
      size="sm"
      onClose={onClose}
      title={t('drawer_title')}
      footer={
        <Button type="submit" form="open-drawer" busy={open.isPending} disabled={!reason.trim()}>
          {t('open_drawer')}
        </Button>
      }
    >
      <form id="open-drawer" onSubmit={submit}>
        <TextField
          label={t('drawer_reason')}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          error={open.error ? errorText(open.error) : undefined}
        />
      </form>
    </Dialog>
  )
}

function Bridges({ bridges, onConnect }: { bridges: Bridge[]; onConnect: () => void }) {
  const t = useT('devices')
  const format = useFormat()
  const { can } = useSession()
  const [renaming, setRenaming] = useState<Bridge | null>(null)
  const connect = can('identity.manage_devices') && (
    <Button variant="secondary" onClick={onConnect}>
      {t('bridge.connect')}
    </Button>
  )
  return (
    <Card title={t('bridges')} actions={bridges.length > 0 ? connect : undefined}>
      {bridges.length === 0 ? (
        <EmptyState title={t('bridge.none')} body={t('bridge.none_body')} action={connect || undefined} />
      ) : (
        <ul className="divide-y divide-line">
          {bridges.map((b) => (
            <li key={b.id} className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0">
              <div className="me-auto">
                <p className="font-medium">{b.name}</p>
                <p className="text-sm text-ink-soft">
                  {b.host && (
                    <>
                      {t('bridge.computer')}: <bdi>{b.host}</bdi> ·{' '}
                    </>
                  )}
                  {b.version && (
                    <>
                      {t('bridge.version')} <bdi dir="ltr">{b.version}</bdi> ·{' '}
                    </>
                  )}
                  {b.seenAt && `${t('bridge.seen')}: ${format.dateTime(b.seenAt)}`}
                </p>
              </div>
              <Badge tone={b.online ? 'good' : 'warn'}>
                {b.online ? t('bridge.online') : t('bridge.offline')}
              </Badge>
              <Button variant="quiet" size="sm" onClick={() => setRenaming(b)}>
                {t('bridge.rename')}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {renaming && <Rename bridge={renaming} onClose={() => setRenaming(null)} />}
    </Card>
  )
}

function Rename({ bridge, onClose }: { bridge: Bridge; onClose: () => void }) {
  const t = useT('devices')
  const errorText = useErrorText('devices')
  const [name, setName] = useState(bridge.name)
  const rename = useAction(devicesApi.renameBridge, { refreshes: [devicesApi.hardware], onDone: onClose })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    rename.mutate({ params: { id: bridge.id }, body: { name } })
  }
  return (
    <Dialog
      open
      size="sm"
      onClose={onClose}
      title={t('bridge.rename')}
      footer={
        <Button type="submit" form="rename-bridge" busy={rename.isPending} disabled={!name.trim()}>
          {t('common:save')}
        </Button>
      }
    >
      <form id="rename-bridge" onSubmit={submit}>
        <TextField
          label={t('bridge.name')}
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={rename.error ? errorText(rename.error) : undefined}
        />
      </form>
    </Dialog>
  )
}

function ConnectBridge({ onClose }: { onClose: () => void }) {
  const t = useT('devices')
  const errorText = useErrorText('devices')
  const [name, setName] = useState('')
  const create = useAction(identityApi.createDevice, { refreshes: [devicesApi.hardware] })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    create.mutate({ body: { name, kind: 'bridge' } })
  }
  if (create.data) {
    return (
      <Dialog
        open
        onClose={onClose}
        title={t('bridge.code_title')}
        footer={<Button onClick={onClose}>{t('common:close')}</Button>}
      >
        <p>{t('bridge.code_body')}</p>
        <p
          dir="ltr"
          data-testid="bridge-command"
          className="my-4 break-all rounded-control bg-sunken p-3 font-mono text-sm"
        >
          node src/main.ts --server {location.origin} --code {create.data.pairingCode}
        </p>
      </Dialog>
    )
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('bridge.connect')}
      footer={
        <Button type="submit" form="connect-bridge" busy={create.isPending} disabled={!name.trim()}>
          {t('common:next')}
        </Button>
      }
    >
      <form id="connect-bridge" onSubmit={submit}>
        <TextField
          label={t('bridge.name')}
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={create.error ? errorText(create.error) : undefined}
        />
      </form>
    </Dialog>
  )
}

const PAPER: string[] = ['ticket', 'receipt', 'report', 'label', 'test']
const CHOICES = ['always', 'ask', 'never'] as const

/** Whether a receipt comes out by itself, till by till. */
function ReceiptChoices() {
  const t = useT('devices')
  const toast = useToast()
  const errorText = useErrorText('devices')
  const choices = useApi(devicesApi.receiptChoices, { live: ['devices', 'identity'] })
  const save = useAction(devicesApi.saveReceiptChoice, { refreshes: [devicesApi.receiptChoices] })
  const field = (tillId: string | null, label: string, value: ReceiptChoice) => (
    <SelectField
      key={tillId ?? 'others'}
      label={label}
      value={value}
      options={CHOICES.map((choice) => ({ value: choice, label: t(`choice.${choice}`) }))}
      onChange={(e) =>
        save.mutate(
          { body: { tillId, choice: e.target.value as ReceiptChoice } },
          { onError: (error) => toast('error', errorText(error)) },
        )
      }
    />
  )
  return (
    <Card>
      <h2 className="font-semibold">{t('choice.title')}</h2>
      <p className="mb-3 text-ink-soft">{t('choice.intro')}</p>
      <QueryView query={choices}>
        {(data) => (
          <div className="grid gap-3 sm:grid-cols-2">
            {data.tills.map((till) => field(till.id, till.name, till.choice))}
            {field(null, t('choice.others'), data.others)}
          </div>
        )}
      </QueryView>
    </Card>
  )
}

/** Which labels from the venue's scale carry a price instead of a weight. */
function ScaleLabelRules() {
  const t = useT('devices')
  const toast = useToast()
  const errorText = useErrorText('devices')
  const rules = useApi(devicesApi.scaleLabels, { live: ['devices'] })
  const save = useAction(devicesApi.saveScaleLabels, { refreshes: [devicesApi.scaleLabels] })
  const [typed, setTyped] = useState<string | null>(null)
  const value = typed ?? rules.data?.pricePrefixes.join(', ') ?? ''
  const pricePrefixes = value.split(/[,،\s]+/).filter(Boolean)
  const wrong = pricePrefixes.some((p) => !/^2[02-9]$/.test(p))
  return (
    <Card>
      <h2 className="font-semibold">{t('labels.title')}</h2>
      <p className="mb-3 text-ink-soft">{t('labels.intro')}</p>
      <form
        className="flex flex-wrap items-start gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (wrong) return
          save.mutate(
            { body: { pricePrefixes } },
            {
              onSuccess: () => toast('done', t('common:saved')),
              onError: (error) => toast('error', errorText(error)),
            },
          )
        }}
      >
        <TextField
          label={t('labels.prefixes')}
          dir="ltr"
          inputMode="numeric"
          value={value}
          error={wrong ? t('labels.wrong') : undefined}
          onChange={(e) => setTyped(e.target.value)}
        />
        <Button type="submit" className="self-end" busy={save.isPending}>
          {t('common:save')}
        </Button>
      </form>
    </Card>
  )
}

/** The latest pages, each to be looked at or printed by the browser. */
function RecentPages() {
  const t = useT('devices')
  const format = useFormat()
  const jobs = useApi(devicesApi.jobs, { query: { show: 'recent' }, live: ['printing'] })
  const pages = (jobs.data ?? []).filter((job) => PAPER.includes(job.kind)).slice(0, 8)
  if (pages.length === 0) return null
  return (
    <Card title={t('recent')}>
      <ul className="grid gap-1">
        {pages.map((job) => (
          <li key={job.id} className="flex flex-wrap items-center justify-between gap-2">
            <span>
              <bdi>{job.title}</bdi>
              <span className="text-sm text-ink-soft">
                {' '}
                · {job.printerName} · {format.dateTime(job.createdAt)}
              </span>
            </span>
            <LinkButton to={`/print/job/${job.id}`} variant="quiet" size="sm">
              {t('recent_look')}
            </LinkButton>
          </li>
        ))}
      </ul>
    </Card>
  )
}
