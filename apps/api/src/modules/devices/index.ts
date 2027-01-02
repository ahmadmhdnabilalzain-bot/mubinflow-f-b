import { addBundleSection, addHealthCheck } from '../../platform/health-checks.ts'
import { addHelpAction } from '../../platform/help-actions.ts'
import { type AppModule, on } from '../../platform/module.ts'
import { describeDevicesApprovals } from './application/approval-subjects.ts'
import { hardwareSection } from './application/bundle.ts'
import { ringForReady } from './application/buzzers.ts'
import { hardwareHealth } from './application/health.ts'
import { restartHelp, testPrintHelp } from './application/help.ts'
import {
  printAllergyWarning,
  printBagLabels,
  printCancellation,
  printFiredTickets,
  printOfferSlip,
} from './application/printing.ts'
import { giveUpSilent } from './application/terminal.ts'
import { devicesRoutes } from './http/routes.ts'

/** The only file other modules may import from devices. */
export { countPeripherals, hardware, removePeripheral } from './application/hardware.ts'
export {
  openDrawer,
  printReceipt,
  printReport,
  type ReceiptRequest,
  testPeripheral,
} from './application/printing.ts'
/** The only file other modules may import from devices. */
export { lastApprovedSale } from './application/proof.ts'
export { receiptAfterPayment } from './application/receipt-choice.ts'
export {
  askTerminalPayment,
  cancelTerminalPayment,
  hasOwnTerminal,
  hasTerminal,
  startTerminalPayment,
  type TerminalPayment,
  terminalPayment,
} from './application/terminal.ts'

addHealthCheck(hardwareHealth)
addBundleSection('hardware', hardwareSection)
addHelpAction('restart_screen', restartHelp)
addHelpAction('test_print', testPrintHelp)

describeDevicesApprovals()

export const devicesModule: AppModule = {
  name: 'devices',
  routes: devicesRoutes,
  handlers: [
    on('ordering.lines_ready', 'devices.ring_buzzer', ringForReady),
    on('ordering.offer_issued', 'devices.print_offer_slip', printOfferSlip),
    on('ordering.bag_packed', 'devices.print_bag_labels', printBagLabels),
    on('ordering.tickets_fired', 'devices.print_tickets', printFiredTickets),
    on('ordering.line_voided', 'devices.print_cancellation', printCancellation),
    on('ordering.allergy_told', 'devices.print_allergy_warning', printAllergyWarning),
  ],
  schedules: [{ name: 'devices.give_up_silent', every: { minutes: 1 }, each: 'branch', run: giveUpSilent }],
}
