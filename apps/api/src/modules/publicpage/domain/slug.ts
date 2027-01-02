/** A first proposal for the name in the address, from the venue's own name. */
export function slugFrom(name: string): string {
  const slug = name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '')
  // A name in Arabic alone leaves nothing: the owner types one.
  return slug.length >= 3 ? slug : 'my-venue'
}
