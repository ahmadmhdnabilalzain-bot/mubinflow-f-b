/** Makes a guest page of a branch part of that venue's installable app. No dependencies: guests' phones load it. */

const link = (rel: string, href: string) => {
  let element = document.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`)
  if (!element) {
    element = document.createElement('link')
    element.rel = rel
    document.head.append(element)
  }
  element.href = href
}

/** Names the venue's app for this page, in the language it is read in. */
export function nameTheApp(branchId: string, language: 'en' | 'ar'): void {
  link('manifest', `/api/guest/app/${branchId}/manifest.webmanifest?lang=${language}`)
  link('apple-touch-icon', `/api/guest/app/${branchId}/icon-180.png`)
}

/** Keeps the pages under one address openable without a connection. Only on a built site over a safe connection. */
export async function keepOpenable(scope: '/order/' | '/t/' | '/book/', built: boolean): Promise<void> {
  if (!built || !('serviceWorker' in navigator)) return
  try {
    const registration = await navigator.serviceWorker.register('/guest-sw.js', { scope })
    const worker = registration.active ?? registration.waiting ?? registration.installing
    const loaded = performance
      .getEntriesByType('resource')
      .map((entry) => new URL(entry.name))
      .filter((url) => url.origin === location.origin && url.pathname.startsWith('/assets/'))
      .map((url) => url.pathname)
    worker?.postMessage({ type: 'keep', urls: [location.pathname, ...loaded] })
  } catch {
    // Without it the page works as before; it just needs a connection.
  }
}
