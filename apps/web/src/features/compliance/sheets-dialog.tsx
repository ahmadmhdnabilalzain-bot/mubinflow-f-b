import { complianceApi } from '@mubinflow/contracts'
import { useApi } from '@/shared/api'
import { fileUrl } from '@/shared/api/client'
import { useT } from '@/shared/i18n'
import { Dialog, EmptyState, QueryView } from '@/shared/ui'

/** The safety sheets, at hand where the chemicals are used. */
export function SheetsDialog({ onClose }: { onClose: () => void }) {
  const t = useT('compliance')
  const chemicals = useApi(complianceApi.chemicals, { live: ['compliance'] })
  return (
    <Dialog open onClose={onClose} title={t('chemicals.tab')}>
      <QueryView query={chemicals}>
        {(items) =>
          items.length === 0 ? (
            <EmptyState title={t('chemicals.empty')} body={t('chemicals.empty_body')} />
          ) : (
            <ul className="grid gap-3">
              {items
                .filter((c) => c.active)
                .map((c) => (
                  <li key={c.id} className="rounded-card border border-line p-4">
                    <p className="text-lg font-semibold">{c.name}</p>
                    <p>{[c.usedFor, c.dilution, c.hazard].filter(Boolean).join(' · ')}</p>
                    {c.sdsFileId ? (
                      <a
                        href={fileUrl(c.sdsFileId)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex min-h-14 items-center font-medium underline"
                      >
                        {t('chemicals.open_sheet')}
                      </a>
                    ) : (
                      <p className="text-ink-soft">{t('chemicals.no_sheet')}</p>
                    )}
                  </li>
                ))}
            </ul>
          )
        }
      </QueryView>
    </Dialog>
  )
}
