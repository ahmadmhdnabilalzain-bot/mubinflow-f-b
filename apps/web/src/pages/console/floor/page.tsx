import { floorApi, type Placement, type PlanTable } from '@mubinflow/contracts'
import { LayoutGrid, Pencil, Plus, Printer } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { AreaDialog } from '@/features/floor/area-dialog'
import { QuickSetup, QuickSetupDialog } from '@/features/floor/quick-setup'
import { TableEditor } from '@/features/floor/table-editor'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { cx } from '@/shared/lib/cx'
import { Button, Card, PageHeader, QueryView, useErrorText, useToast } from '@/shared/ui'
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
  const toast = useToast()
  const errorText = useErrorText('floor')
  const [areaId, setAreaId] = useState(areas[0]?.id ?? '')
  const [selected, setSelected] = useState<string | null>(null)
  const [editing, setEditing] = useState<'new' | 'this' | null>(null)
  // What was just dragged stays where it was put until the server has it.
  const [placed, setPlaced] = useState<Record<string, Placement>>({})
  const area = areas.find((a) => a.id === areaId) ?? areas[0]
  const shown: PlanTable[] = tables
    .filter((x) => x.areaId === area?.id)
    .map((x) => ({ ...x, ...placed[x.id] }))
  const chosen = shown.find((x) => x.id === selected)
  const save = useAction(floorApi.saveLayout, { refreshes: [floorApi.getPlan] })
  const add = useAction(floorApi.addTable, {
    refreshes: [floorApi.getPlan, floorApi.listTables],
    onDone: (table) => setSelected(table.id),
  })
  const place = (id: string, { x, y, width, height, rotation, shape }: Placement) => {
    const next = { x, y, width, height, rotation, shape }
    setPlaced((all) => ({ ...all, [id]: next }))
    save.mutate(
      { body: { tables: [{ id, ...next }] } },
      {
        onError: (error) => {
          toast('error', errorText(error))
          setPlaced(({ [id]: _, ...rest }) => rest)
        },
      },
    )
  }
  if (!area) return null
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        {areas.map((a) => (
          <button
            key={a.id}
            type="button"
            aria-pressed={a.id === area.id}
            onClick={() => {
              setAreaId(a.id)
              setSelected(null)
            }}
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
      <div className="grid items-start gap-4 xl:grid-cols-[1fr_22rem]">
        <div className="grid min-w-0 gap-2">
          <FloorPlan
            label={t('plan_of', { name: localName(area) })}
            tables={shown}
            selectedIds={selected ? [selected] : []}
            onSelect={(x) => setSelected(x.id)}
            onEdit={place}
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
                    kind: shown.at(-1)?.kind ?? 'table',
                    seats: shown.at(-1)?.seats ?? 4,
                  },
                })
              }
            >
              {t('table.add')}
            </Button>
          </div>
        </div>
        {chosen ? (
          <TableEditor
            key={chosen.id}
            table={chosen}
            tables={tables}
            areas={areas}
            onPlace={place}
            onRemoved={() => setSelected(null)}
          />
        ) : (
          <p className="rounded-card border border-dashed border-line p-5 text-ink-soft">
            {t('table.choose')}
          </p>
        )}
      </div>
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
