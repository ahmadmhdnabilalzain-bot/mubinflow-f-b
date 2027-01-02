import { floorApi, type RoomElement } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { LayoutGrid, Pencil, Plus, Printer, Redo2, Undo2, ZoomIn, ZoomOut } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { useSession } from '@/entities/session'
import { AreaDialog } from '@/features/floor/area-dialog'
import { PicturesPanel } from '@/features/floor/pictures-panel'
import { QuickSetup, QuickSetupDialog } from '@/features/floor/quick-setup'
import { ElementPanel, RoomPanel } from '@/features/floor/room-panel'
import { TableEditor } from '@/features/floor/table-editor'
import { useLayout } from '@/features/floor/use-layout'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { cx } from '@/shared/lib/cx'
import { Button, Card, IconButton, PageHeader, QueryView, useErrorText, useToast } from '@/shared/ui'
import { FloorPlan } from '@/widgets/floor-plan'

export default function FloorPage() {
  const t = useT('floor')
  const plan = useApi(floorApi.getPlan, { live: ['floor'] })
  const [adding, setAdding] = useState(false)
  const has = (plan.data?.areas.length ?? 0) > 0
  return (
    <>
      <PageHeader
        title={t('title')}
        intro={t('intro')}
        actions={
          has && (
            <>
              <Button
                variant="secondary"
                icon={<LayoutGrid className="size-4" aria-hidden />}
                onClick={() => setAdding(true)}
              >
                {t('setup.more')}
              </Button>
              <Link
                to="/print/table-cards"
                className="inline-flex h-11 items-center gap-2 rounded-control bg-brand px-4 font-medium text-on-brand hover:bg-brand-strong"
              >
                <Printer className="size-4" aria-hidden />
                {t('code.print_all')}
              </Link>
            </>
          )
        }
      />
      <QueryView query={plan}>
        {(data) =>
          data.areas.length === 0 ? (
            <Card title={t('setup.title')} className="max-w-2xl">
              <p className="mb-4 text-ink-soft">{t('setup.intro')}</p>
              <QuickSetup />
            </Card>
          ) : (
            <Plan areas={data.areas} tables={data.tables} />
          )
        }
      </QueryView>
      {adding && <QuickSetupDialog onClose={() => setAdding(false)} />}
    </>
  )
}

type Data = NonNullable<ReturnType<typeof useApi<typeof floorApi.getPlan>>['data']>

function Plan({ areas, tables }: Data) {
  const t = useT('floor')
  const localName = useLocalName()
  const [areaId, setAreaId] = useState(areas[0]?.id ?? '')
  const [editing, setEditing] = useState<'new' | 'this' | null>(null)
  const area = areas.find((a) => a.id === areaId) ?? areas[0]
  if (!area) return null
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        {areas.map((a) => (
          <button
            key={a.id}
            type="button"
            aria-pressed={a.id === area.id}
            onClick={() => setAreaId(a.id)}
            className={cx(
              'min-h-11 rounded-full border px-4 font-medium',
              a.id === area.id
                ? 'border-brand bg-brand text-on-brand'
                : 'border-line bg-surface hover:bg-sunken',
            )}
          >
            {localName(a)}
          </button>
        ))}
        <Button
          variant="quiet"
          icon={<Plus className="size-4" aria-hidden />}
          onClick={() => setEditing('new')}
        >
          {t('area.add')}
        </Button>
        <Button
          variant="quiet"
          icon={<Pencil className="size-4" aria-hidden />}
          onClick={() => setEditing('this')}
        >
          {t('area.edit')}
        </Button>
      </div>
      <AreaPlan key={area.id} area={area} areas={areas} tables={tables} />
      {editing && (
        <AreaDialog
          area={editing === 'this' ? area : null}
          onClose={() => setEditing(null)}
          onSaved={setAreaId}
        />
      )}
    </div>
  )
}

function AreaPlan({ area, areas, tables }: Data & { area: Data['areas'][number] }) {
  const t = useT('floor')
  const localName = useLocalName()
  const toast = useToast()
  const errorText = useErrorText('floor')
  const { branch } = useSession()
  const [selected, setSelected] = useState<string | null>(null)
  const [zoom, setZoom] = useState(1)
  const onError = useCallback((error: unknown) => toast('error', errorText(error)), [toast, errorText])
  const layout = useLayout(
    area,
    tables.filter((x) => x.areaId === area.id),
    onError,
  )
  const { room } = layout
  const chosen = layout.tables.find((x) => x.id === selected)
  const element = room.elements.find((x) => x.id === selected)
  const add = useAction(floorApi.addTable, {
    refreshes: [floorApi.getPlan, floorApi.listTables],
    onDone: (table) => setSelected(table.id),
  })

  const putElement = (next: RoomElement) =>
    layout.changeRoom({ ...room, elements: room.elements.map((e) => (e.id === next.id ? next : e)) })
  const copy = (id: string) => {
    const from = room.elements.find((e) => e.id === id)
    if (!from) {
      if (layout.tables.some((x) => x.id === id)) layout.copyTable(id, setSelected)
      return
    }
    const made = { ...from, id: newId(), x: Math.min(5000, from.x + 40), y: Math.min(5000, from.y + 40) }
    layout.changeRoom({ ...room, elements: [...room.elements, made] })
    setSelected(made.id)
  }
  const removeThing = (id: string) => {
    if (id === 'backdrop') layout.changeRoom({ ...room, backdrop: null })
    else if (room.elements.some((e) => e.id === id)) {
      layout.changeRoom({ ...room, elements: room.elements.filter((e) => e.id !== id) })
    } else return
    setSelected(null)
  }

  // Undo and redo work wherever the focus is, except in a field, which has its own.
  useEffect(() => {
    const keys = (event: globalThis.KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return
      if (event.target instanceof HTMLInputElement && event.target.type !== 'range') return
      const key = event.key.toLowerCase()
      if (key === 'z') event.shiftKey ? layout.redo() : layout.undo()
      else if (key === 'y') layout.redo()
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  })

  return (
    <div className="grid items-start gap-4 xl:grid-cols-[1fr_22rem]">
      <div className="grid min-w-0 gap-2">
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            size="sm"
            icon={<Undo2 className="size-4" aria-hidden />}
            disabled={!layout.canUndo}
            onClick={layout.undo}
          >
            {t('undo')}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            icon={<Redo2 className="size-4" aria-hidden />}
            disabled={!layout.canRedo}
            onClick={layout.redo}
          >
            {t('redo')}
          </Button>
          <IconButton label={t('zoom_out')} size="sm" onClick={() => setZoom((z) => Math.max(0.4, z - 0.2))}>
            <ZoomOut className="size-4" aria-hidden />
          </IconButton>
          <IconButton label={t('zoom_in')} size="sm" onClick={() => setZoom((z) => Math.min(2, z + 0.2))}>
            <ZoomIn className="size-4" aria-hidden />
          </IconButton>
        </div>
        <FloorPlan
          label={t('plan_of', { name: localName(area) })}
          tables={layout.tables}
          room={room}
          zoom={zoom}
          showBackdrop
          selectedIds={selected ? [selected] : []}
          onSelect={(x) => setSelected(x.id)}
          onSelectThing={setSelected}
          onEdit={{
            table: layout.changeTable,
            element: putElement,
            backdrop: (backdrop) => layout.changeRoom({ ...room, backdrop }),
            remove: removeThing,
            copy,
          }}
          elementLabel={(e) => (e.id === 'backdrop' ? t('room.drawing') : t(`element.${e.kind}`))}
          handleLabels={{ resize: t('table.resize'), rotate: t('table.rotate') }}
          decorate={(x) => ({ badge: t('seats_short', { count: x.seats }) })}
        />
        <p className="text-sm text-ink-soft">{t('plan_help')}</p>
        <div>
          <Button
            variant="secondary"
            busy={add.isPending}
            icon={<Plus className="size-4" aria-hidden />}
            onClick={() =>
              add.mutate({
                body: {
                  areaId: area.id,
                  kind: layout.tables.at(-1)?.kind ?? 'table',
                  seats: layout.tables.at(-1)?.seats ?? 4,
                },
              })
            }
          >
            {t('table.add')}
          </Button>
        </div>
      </div>
      <div className="grid min-w-0 gap-4">
        {chosen ? (
          <TableEditor
            key={chosen.id}
            table={chosen}
            tables={tables}
            areas={areas}
            onPlace={layout.changeTable}
            onCopy={() => copy(chosen.id)}
            onRemoved={() => setSelected(null)}
          />
        ) : element ? (
          <ElementPanel
            element={element}
            onTurn={(by) => putElement({ ...element, rotation: (element.rotation + by + 360) % 360 })}
            onCopy={() => copy(element.id)}
            onRemove={() => removeThing(element.id)}
          />
        ) : (
          <p className="rounded-card border border-dashed border-line p-5 text-ink-soft">
            {t('table.choose')}
          </p>
        )}
        {chosen && (
          <PicturesPanel
            key={`pictures-${chosen.id}`}
            title={t('picture.of_table', { name: chosen.name })}
            subject="table"
            subjectId={chosen.id}
            branchId={branch.id}
          />
        )}
        <PicturesPanel
          title={t('picture.of_area', { name: localName(area) })}
          subject="area"
          subjectId={area.id}
          branchId={branch.id}
        />
        <PicturesPanel title={t('picture.of_venue')} subject="venue" branchId={branch.id} />
        <RoomPanel
          room={room}
          venues={branch.venueTypes}
          outdoor={area.outdoor}
          onChange={layout.changeRoom}
          onSelect={setSelected}
        />
      </div>
    </div>
  )
}
