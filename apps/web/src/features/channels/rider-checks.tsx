import { channelsApi, type Driver } from '@mubinflow/contracts'
import { useState } from 'react'
import { useAction } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, Dialog, useErrorText, useToast } from '@/shared/ui'

const ITEMS = ['uniform', 'noBackpack', 'noPassenger', 'vehicleSystem'] as const

/** What the register warns about, and today's kit check. */
export function RiderChecks({ rider, mayCheck }: { rider: Driver; mayCheck: boolean }) {
  const t = useT('channels')
  const [open, setOpen] = useState(false)
  return (
    <span className="flex flex-wrap items-center gap-2">
      {rider.warnings.map((w) => (
        <span key={w} className="text-sm text-warn">
          {t(`rider.${w}`)}
        </span>
      ))}
      {rider.kitCheckDue && mayCheck && (
        <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
          {t('rider.check_kit')}
        </Button>
      )}
      {open && <KitDialog rider={rider} onClose={() => setOpen(false)} />}
    </span>
  )
}

function KitDialog({ rider, onClose }: { rider: Driver; onClose: () => void }) {
  const t = useT('channels')
  const toast = useToast()
  const errorText = useErrorText('channels')
  const [ticked, setTicked] = useState<string[]>([])
  const check = useAction(channelsApi.kitCheck, { refreshes: [channelsApi.deliveries], onDone: onClose })
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('rider.kit_title', { name: rider.name })}
      footer={
        <Button
          size="lg"
          busy={check.isPending}
          disabled={ticked.length < ITEMS.length}
          onClick={() =>
            check.mutate(
              {
                params: { id: rider.id },
                body: { uniform: true, noBackpack: true, noPassenger: true, vehicleSystem: true },
              },
              { onError: (e) => toast('error', errorText(e)) },
            )
          }
        >
          {t('rider.confirm')}
        </Button>
      }
    >
      <ul className="grid gap-2">
        {ITEMS.map((item) => (
          <li key={item}>
            <label className="flex min-h-14 items-center gap-3">
              <input
                type="checkbox"
                className="size-6"
                checked={ticked.includes(item)}
                onChange={(e) =>
                  setTicked(e.target.checked ? [...ticked, item] : ticked.filter((x) => x !== item))
                }
              />
              <span>{t(`rider.${item}`)}</span>
            </label>
          </li>
        ))}
      </ul>
    </Dialog>
  )
}
