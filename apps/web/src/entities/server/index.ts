import { type CloudLink, syncApi } from '@mubinflow/contracts'
import { useApi } from '@/shared/api'

/** How this server works with the cloud. Undefined until known. */
export const useLink = () => useApi(syncApi.link, { live: ['sync'] }).data

/**
 * On a venue's own server that works together with the cloud: the link. Otherwise null. What concerns the whole company,
 * such as the accounts, is done in the cloud and not offered here.
 */
export function useVenueLink(): CloudLink | null {
  const link = useLink()
  return link?.isVenueServer && link.state !== 'unlinked' ? link : null
}
