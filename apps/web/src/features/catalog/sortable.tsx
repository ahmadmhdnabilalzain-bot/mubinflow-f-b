import { ArrowDown, ArrowUp, GripVertical } from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'
import { useT } from '@/shared/i18n'
import { cx } from '@/shared/lib/cx'
import { IconButton } from '@/shared/ui'

/** A list that is put in order by dragging, or with its up and down buttons on touch screens and keyboards. */
export function Sortable<T extends { id: string }>({
  items,
  nameOf,
  onReorder,
  disabled,
  className,
  itemClassName,
  children,
}: {
  items: T[]
  nameOf: (item: T) => string
  onReorder: (ids: string[]) => void
  disabled?: boolean
  className?: string
  itemClassName?: string
  children: (item: T, controls: ReactNode) => ReactNode
}) {
  const t = useT('catalog')
  const [order, setOrder] = useState(items)
  const [dragged, setDragged] = useState<string | null>(null)
  useEffect(() => setOrder(items), [items])

  const move = (id: string, to: number) => {
    const from = order.findIndex((i) => i.id === id)
    if (from < 0 || to < 0 || to >= order.length || from === to) return
    const next = [...order]
    const [item] = next.splice(from, 1)
    next.splice(to, 0, item as T)
    setOrder(next)
    onReorder(next.map((i) => i.id))
  }

  return (
    <ul className={className}>
      {order.map((item, index) => (
        <li
          key={item.id}
          draggable={!disabled}
          onDragStart={(e) => {
            e.stopPropagation()
            setDragged(item.id)
            e.dataTransfer.effectAllowed = 'move'
            e.dataTransfer.setData('text/plain', item.id)
          }}
          onDragOver={(e) => dragged && e.preventDefault()}
          onDrop={(e) => {
            if (!dragged) return
            e.preventDefault()
            e.stopPropagation()
            move(dragged, index)
            setDragged(null)
          }}
          onDragEnd={() => setDragged(null)}
          className={cx(itemClassName, dragged === item.id && 'opacity-50')}
        >
          {children(
            item,
            disabled ? null : (
              <span className="flex shrink-0 items-center">
                <GripVertical className="hidden size-5 cursor-grab text-ink-soft sm:block" aria-hidden />
                <IconButton
                  label={t('moveUp', { name: nameOf(item) })}
                  size="sm"
                  disabled={index === 0}
                  onClick={() => move(item.id, index - 1)}
                >
                  <ArrowUp className="size-4" aria-hidden />
                </IconButton>
                <IconButton
                  label={t('moveDown', { name: nameOf(item) })}
                  size="sm"
                  disabled={index === order.length - 1}
                  onClick={() => move(item.id, index + 1)}
                >
                  <ArrowDown className="size-4" aria-hidden />
                </IconButton>
              </span>
            ),
          )}
        </li>
      ))}
    </ul>
  )
}
