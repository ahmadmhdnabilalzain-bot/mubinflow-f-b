import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router/dom'
import { ApprovalProvider } from './app/approval-provider.tsx'
import { router } from './app/routes.tsx'
import './app/styles.css'
import { ApiError } from './shared/api'
import { I18nProvider } from './shared/i18n'
import { ToastProvider } from './shared/ui'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      // Mistakes are not retried. Lost connections are.
      retry: (count, error) =>
        !(error instanceof ApiError && error.status >= 400 && error.status < 500) && count < 3,
    },
    // A change made without a connection fails and is said so. Held back quietly, it would be sent later unseen, or
    // be lost with a reload. What must survive is kept on the device by name (features/kept).
    mutations: { networkMode: 'always' },
  },
})

const root = document.getElementById('root')
if (!root) throw new Error('#root is missing')
createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <ToastProvider>
          <ApprovalProvider>
            <RouterProvider router={router} />
          </ApprovalProvider>
        </ToastProvider>
      </I18nProvider>
    </QueryClientProvider>
  </StrictMode>,
)

// Browsers allow this over https and on the computer itself, not over plain http to another computer.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register('/sw.js').catch(() => undefined)
}
