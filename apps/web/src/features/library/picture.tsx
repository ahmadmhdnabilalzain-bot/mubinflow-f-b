import { cx } from '@/shared/lib/cx'

/** The photo of a library dish, if there is one. It is decoration: the name beside it says what it is. */
export function LibraryPicture({ pictureKey, className }: { pictureKey: string | null; className?: string }) {
  if (!pictureKey) return null
  return (
    <img
      src={`/api/library/pictures/${pictureKey}`}
      alt=""
      loading="lazy"
      className={cx('shrink-0 rounded-card bg-sunken object-cover', className)}
    />
  )
}
