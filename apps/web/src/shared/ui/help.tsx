import { CircleQuestionMark } from 'lucide-react'
import { createContext, useContext, useEffect } from 'react'
import { useT } from '../i18n'
import { IconButton } from './button.tsx'

export interface Help {
  open: boolean
  toggle: () => void
  /** A header that shows the button says so, and the page then needs none of its own. */
  placed: () => () => void
}

/** The help of the page being shown, if it has one. */
export const HelpContext = createContext<Help | null>(null)

/** The "?" that shows the help of a page again. Headers place it; it is nothing on a page without help. */
export function HelpButton({ size = 'md' }: { size?: 'md' | 'lg' }) {
  const help = useContext(HelpContext)
  const t = useT('help')
  const placed = help?.placed
  useEffect(() => placed?.(), [placed])
  if (!help) return null
  return (
    <IconButton label={t('button')} size={size} aria-expanded={help.open} onClick={help.toggle}>
      <CircleQuestionMark className="size-5" aria-hidden />
    </IconButton>
  )
}
