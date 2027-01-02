/**
 * The card machine makers, as the bridge program declares them: one file each in apps/bridge/src/terminals/makers.
 * The server ships the bridge's folder beside its own, and reads only what a maker says about itself.
 */
export { makerNamed, makers } from '../../../../../bridge/src/terminals/registry.ts'
export type { TerminalMaker } from '../../../../../bridge/src/terminals/types.ts'
