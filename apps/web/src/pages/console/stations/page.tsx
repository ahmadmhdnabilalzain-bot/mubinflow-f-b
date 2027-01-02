import { orderingApi, PrepArea, type Station } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import {
  Button,
  ChipGroup,
  Dialog,
  EmptyState,
  PageHeader,
  QueryView,
  Table,
  TextField,
  Toggle,
  useErrorText,
} from '@/shared/ui'

export default function StationsPage() {
  const t = useT('ordering')
  const localName = useLocalName()
  const [editing, setEditing] = useState<Station | 'new' | null>(null)
  const stations = useApi(orderingApi.stations, { live: ['ordering'] })
  const add = (
    <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setEditing('new')}>
      {t('stations.add')}
    </Button>
  )
  return (
    <>
      <PageHeader title={t('stations.title')} intro={t('stations.intro')} actions={add} />
      <QueryView query={stations}>
        {(items) =>
          items.length === 0 ? (
            <EmptyState title={t('stations.empty')} body={t('stations.empty_body')} />
          ) : (
            <Table
              caption={t('stations.title')}
              rows={items}
              rowKey={(s) => s.id}
              onOpen={setEditing}
              columns={[
                { key: 'name', header: t('stations.name'), cell: (s) => localName(s) },
                {
                  key: 'areas',
                  header: t('stations.makes'),
                  cell: (s) =>
                    [
                      ...s.areas.map((a) => t(`area.${a}`)),
                      ...(s.takesPork ? [t('line.holds_pork')] : []),
                    ].join(t('list_comma')) || '—',
                },
                {
                  key: 'printer',
                  header: t('stations.printer'),
                  optional: true,
                  cell: (s) => s.printer ?? '—',
                },
              ]}
            />
          )
        }
      </QueryView>
      {editing && (
        <StationDialog station={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      )}
    </>
  )
}

function StationDialog({ station, onClose }: { station: Station | null; onClose: () => void }) {
  const t = useT('ordering')
  const errorText = useErrorText('ordering')
  const [id] = useState(() => station?.id ?? newId())
  const [name, setName] = useState(station?.name ?? '')
  const [nameAr, setNameAr] = useState(station?.nameAr ?? '')
  const [areas, setAreas] = useState<string[]>(station?.areas ?? [])
  const [printer, setPrinter] = useState(station?.printer ?? '')
  const [backup, setBackup] = useState(station?.backupPrinter ?? '')
  const [takesPork, setTakesPork] = useState(station?.takesPork ?? false)
  const save = useAction(orderingApi.saveStation, { refreshes: [orderingApi.stations], onDone: onClose })
  const submit = (archived: boolean) =>
    save.mutate({
      params: { id },
      body: {
        name,
        nameAr: nameAr || null,
        areas: areas.map((a) => PrepArea.parse(a)),
        printer: printer || null,
        backupPrinter: backup || null,
        takesPork,
        archived,
      },
    })
  return (
    <Dialog
      open
      onClose={onClose}
      kind="panel"
      title={station ? t('stations.edit') : t('stations.add')}
      footer={
        <>
          {station && (
            <Button variant="secondary" className="me-auto" onClick={() => submit(true)}>
              {t('stations.remove')}
            </Button>
          )}
          <Button busy={save.isPending} disabled={!name.trim()} onClick={() => submit(false)}>
            {t('common:save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
        <TextField label={t('stations.name')} value={name} onChange={(e) => setName(e.target.value)} />
        <TextField
          label={t('stations.name_ar')}
          dir="rtl"
          value={nameAr}
          onChange={(e) => setNameAr(e.target.value)}
        />
        <ChipGroup
          label={t('stations.makes')}
          options={PrepArea.options
            .filter((a) => a !== 'none')
            .map((a) => ({ value: a, label: t(`area.${a}`) }))}
          value={areas}
          onChange={setAreas}
        />
        <Toggle label={t('stations.pork')} checked={takesPork} onChange={setTakesPork} />
        <TextField
          label={t('stations.printer')}
          hint={t('stations.printer_hint')}
          dir="ltr"
          value={printer}
          onChange={(e) => setPrinter(e.target.value)}
        />
        <TextField
          label={t('stations.backup_printer')}
          dir="ltr"
          value={backup}
          onChange={(e) => setBackup(e.target.value)}
        />
      </div>
    </Dialog>
  )
}
