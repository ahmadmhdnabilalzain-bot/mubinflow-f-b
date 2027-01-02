import type { WalletLinks } from '@mubinflow/contracts'
import { WalletCards } from 'lucide-react'
import { useT } from '@/shared/i18n'
import { Button } from './button.tsx'

/** The buttons that put a guest's card in their phone. Shows nothing where no wallet is set up. */
export function AddToWallet({ links, file }: { links: WalletLinks | undefined; file: string }) {
  const t = useT('common')
  if (!links || (!links.apple && !links.google)) return null
  return (
    <div className="grid justify-items-center gap-2">
      <div className="flex flex-wrap justify-center gap-2">
        {links.apple && (
          <Button
            variant="secondary"
            icon={<WalletCards className="size-4" aria-hidden />}
            onClick={() => download(links.apple ?? '', `${file}.pkpass`)}
          >
            {t('wallet.apple')}
          </Button>
        )}
        {links.google && (
          <a
            href={links.google}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-12 items-center gap-2 rounded-control border border-line bg-surface px-4 font-medium"
          >
            <WalletCards className="size-4" aria-hidden />
            {t('wallet.google')}
          </a>
        )}
      </div>
      {links.practice && <p className="text-sm text-ink-soft">{t('wallet.practice')}</p>}
    </div>
  )
}

/** iPhones open a pass by its type. */
function download(base64: string, name: string) {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
  const address = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.apple.pkpass' }))
  const link = document.createElement('a')
  link.href = address
  link.download = name
  link.click()
  URL.revokeObjectURL(address)
}
