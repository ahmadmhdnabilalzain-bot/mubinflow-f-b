import { type AppModule, on } from '../../platform/module.ts'
import { addHealthCheck } from '../upkeep/index.ts'
import { hardwareHealth } from './application/health.ts'
import { printCancellation, printFiredTickets } from './application/printing.ts'
import { giveUpSilent } from './application/terminal.ts'
import { devicesRoutes } from './http/routes.ts'

/** The only file other modules may import from devices. */
export { countPeripherals } from './application/hardware.ts'
export { openDrawer, printReceipt, printReport, type ReceiptRequest } from './application/printing.ts'
export {
  askTerminalPayment,
  cancelTerminalPayment,
  hasTerminal,
  startTerminalPayment,
  type TerminalPayment,
  terminalPayment,
} from './application/terminal.ts'

addHealthCheck(hardwareHealth)

export const devicesModule: AppModule = {
  name: 'devices',
  routes: devicesRoutes,
  handlers: [
    on('ordering.tickets_fired', 'devices.print_tickets', printFiredTickets),
    on('ordering.line_voided', 'devices.print_cancellation', printCancellation),
  ],
  schedules: [{ name: 'devices.give_up_silent', every: { minutes: 1 }, each: 'branch', run: giveUpSilent }],
}
