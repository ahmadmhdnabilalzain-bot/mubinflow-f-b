import type { AppModule } from '../../platform/module.ts'

/** The only file other modules may import from inbox. */
export const inboxModule: AppModule = { name: 'inbox' }
