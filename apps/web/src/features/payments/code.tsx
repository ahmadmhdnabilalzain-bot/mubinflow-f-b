import { useState } from 'react'
import { useT } from '@/shared/i18n'
import { Button, Dialog } from '@/shared/ui'

/**
 * Copies text, also on a venue's own server, which is not on https and so has no clipboard of the browser's.
 */
async function copy(text: string): Promise<boolean> {
  if (navigator.clipboard) {
    return navigator.clipboard.writeText(text).then(
      () => true,
      () => false,
    )
  }
  const box = document.createElement('textarea')
  box.value = text
  document.body.append(box)
  box.select()
  const done = document.execCommand('copy')
  box.remove()
  return done
}

/** Prints the code and nothing else of the screen, on whatever printer the device has. */
function printAlone(text: string) {
  const frame = document.createElement('iframe')
  // Off the screen rather than hidden: a hidden frame prints as nothing.
  frame.style.position = 'fixed'
  frame.style.insetInlineStart = '-1000px'
  document.body.append(frame)
  const page = frame.contentDocument
  if (!page || !frame.contentWindow) return frame.remove()
  page.body.dir = 'ltr'
  page.body.style.font = '600 20pt monospace'
  page.body.textContent = text
  frame.contentWindow.addEventListener('afterprint', () => frame.remove())
  frame.contentWindow.print()
}

/** A card or pass code, large enough to read out, with ways to take it away. */
export function Code({ value, printable }: { value: string; printable?: boolean }) {
  const t = useT('payments')
  const [copied, setCopied] = useState(false)
  return (
    <div className="grid justify-items-center gap-3">
      <p className="num text-center text-3xl font-semibold tracking-wider" data-testid="code">
        <bdi dir="ltr">{value}</bdi>
      </p>
      <div className="flex flex-wrap justify-center gap-2" data-no-print>
        <Button size="lg" variant="secondary" onClick={() => copy(value).then(setCopied)}>
          {t(copied ? 'code.copied' : 'code.copy')}
        </Button>
        {printable && (
          <Button size="lg" variant="secondary" onClick={() => printAlone(value)}>
            {t('code.print')}
          </Button>
        )}
        {/* Phones offer their own ways to send it on. */}
        {typeof navigator.share === 'function' && (
          <Button
            size="lg"
            variant="secondary"
            // Closing the phone's sheet without sending is not a fault.
            onClick={() => navigator.share({ text: value }).catch(() => {})}
          >
            {t('code.share')}
          </Button>
        )}
      </div>
    </div>
  )
}

export function CodeDialog({ code, onClose }: { code: string | null; onClose: () => void }) {
  const t = useT('payments')
  return (
    <Dialog
      open={code !== null}
      onClose={onClose}
      title={t('cards.code_title')}
      footer={
        <Button size="lg" onClick={onClose}>
          {t('cards.code_done')}
        </Button>
      }
    >
      <Code value={code ?? ''} printable />
    </Dialog>
  )
}
