import { catalogApi, type OptionGroup } from '@mubinflow/contracts'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { Can, useSession } from '@/entities/session'
import { GroupDialog } from '@/features/catalog/group-dialog'
import { useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { Button, EmptyState, PageHeader, QueryView, Table } from '@/shared/ui'

export default function MenuOptionsPage() {
  const t = useT('catalog')
  const localName = useLocalName()
  const { can } = useSession()
  const [search, setSearch] = useSearchParams()
  const [open, setOpen] = useState<OptionGroup | 'new' | null>(null)
  const groups = useApi(catalogApi.listGroups, { live: ['catalog'] })
  // A link from the menu check opens the group that needs attention.
  const linked = groups.data?.find((g) => g.id === search.get('group'))
  const shown = open ?? (can('catalog.manage_menu') ? linked : undefined)
  const add = (
    <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setOpen('new')}>
      {t('groups.new')}
    </Button>
  )
  return (
    <>
      <PageHeader
        title={t('groups.title')}
        intro={t('groups.intro')}
        actions={<Can permission="catalog.manage_menu">{add}</Can>}
      />
      <QueryView query={groups}>
        {(all) =>
          all.length === 0 ? (
            <EmptyState
              title={t('groups.empty')}
              body={t('groups.empty_body')}
              action={<Can permission="catalog.manage_menu">{add}</Can>}
            />
          ) : (
            <Table<OptionGroup>
              caption={t('groups.title')}
              rows={all}
              rowKey={(g) => g.id}
              {...(can('catalog.manage_menu') ? { onOpen: setOpen } : {})}
              columns={[
                { key: 'name', header: t('field.item_group'), cell: localName },
                { key: 'kind', header: t('groups.kind'), optional: true, cell: (g) => t(`kind.${g.kind}`) },
                {
                  key: 'options',
                  header: t('groups.options'),
                  cell: (g) => g.options.map(localName).join(', '),
                },
                { key: 'used', header: t('groups.used_by'), align: 'end', cell: (g) => g.usedBy },
              ]}
            />
          )
        }
      </QueryView>
      {shown && (
        <GroupDialog
          group={shown === 'new' ? null : shown}
          onClose={() => {
            setOpen(null)
            setSearch({}, { replace: true })
          }}
        />
      )}
    </>
  )
}
