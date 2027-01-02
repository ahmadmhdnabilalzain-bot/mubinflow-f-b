import { cx } from '@/shared/lib/cx'

/** The picture of a library dish. It is decoration: the name beside it says what it is. */
export function LibraryPicture({ pictureKey, className }: { pictureKey: string; className?: string }) {
  return (
    <img
      src={`/api/library/pictures/${pictureKey}`}
      alt=""
      loading="lazy"
      className={cx('shrink-0 rounded-card bg-sunken object-cover', className)}
    />
  )
}
