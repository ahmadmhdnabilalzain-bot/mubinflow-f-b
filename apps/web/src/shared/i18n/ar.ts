import { collect } from './collect.ts'

export default collect(import.meta.glob('./locales/*/ar.json', { eager: true, import: 'default' }))
