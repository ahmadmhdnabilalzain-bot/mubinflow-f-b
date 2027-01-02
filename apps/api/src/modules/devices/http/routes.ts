import { devicesApi as api } from '@mubinflow/contracts'
import type { Implement } from '../../../platform/http.ts'
import { claimJobs, hello, report } from '../application/bridge.ts'
import { buzzers, giveBuzzer, ringBuzzer } from '../application/buzzers.ts'
import { chooseTip, display, displayTills, showOnDisplay } from '../application/display.ts'
import {
  addPeripheral,
  hardware,
  removePeripheral,
  renameBridge,
  updatePeripheral,
} from '../application/hardware.ts'
import { dismissJob, jobPicture, jobView, listJobs } from '../application/jobs.ts'
import { menuBoards, removeMenuBoard, saveMenuBoard, shownOnBoard } from '../application/menu-boards.ts'
import {
  allowReceipt,
  openDrawer,
  printAgain,
  printLabel,
  printReceipt,
  testPeripheral,
  weigh,
} from '../application/printing.ts'
import { receiptChoices, saveReceiptChoice } from '../application/receipt-choice.ts'
import { saveScaleLabels, scaleLabels } from '../application/scale-labels.ts'
import { scanned } from '../application/scan.ts'
import { becomeSpare, endSpare, spares } from '../application/spare.ts'
import { replaceable, takeOverDevice } from '../application/take-over.ts'

export function devicesRoutes(implement: Implement): void {
  implement(api.hardware, (ctx) => hardware(ctx))
  implement(api.addPeripheral, (ctx, { body }) => addPeripheral(ctx, body))
  implement(api.updatePeripheral, (ctx, { params, body }) => updatePeripheral(ctx, params.id, body))
  implement(api.removePeripheral, (ctx, { params }) => removePeripheral(ctx, params.id))
  implement(api.testPeripheral, (ctx, { params }) => testPeripheral(ctx, params.id))
  implement(api.openDrawerTest, (ctx, { params, body }) => {
    // Setting up printers does not by itself let anybody open a drawer with money in it.
    ctx.require('payments.drawer')
    return openDrawer(ctx, { reason: body.reason, printerId: params.id })
  })
  implement(api.renameBridge, (ctx, { params, body }) => renameBridge(ctx, params.id, body.name))

  implement(api.printReceipt, async (ctx, { body }) => {
    await allowReceipt(ctx, body)
    return printReceipt(ctx, body)
  })
  implement(api.receiptChoices, (ctx) => receiptChoices(ctx))
  implement(api.saveReceiptChoice, (ctx, { body }) => saveReceiptChoice(ctx, body))
  implement(api.printLabel, (ctx, { body }) => printLabel(ctx, body))
  implement(api.jobs, (ctx, { query }) => listJobs(ctx, query.show))
  implement(api.job, (ctx, { params }) => jobView(ctx, params.id))
  implement(api.jobPicture, (ctx, { params }) => jobPicture(ctx, params.id))
  implement(api.retryJob, (ctx, { params, body }) => printAgain(ctx, params.id, body.printerId))
  implement(api.dismissJob, (ctx, { params }) => dismissJob(ctx, params.id))
  implement(api.weigh, (ctx, { body }) => weigh(ctx, body.tillId))
  implement(api.scaleLabels, (ctx) => scaleLabels(ctx))
  implement(api.saveScaleLabels, (ctx, { body }) => saveScaleLabels(ctx, body))
  implement(api.scanned, (ctx, { params }) => scanned(ctx, params.code))

  implement(api.showOnDisplay, (ctx, { params, body }) => showOnDisplay(ctx, params.till, body))
  implement(api.display, (ctx, { params }) => display(ctx, params.till))
  implement(api.chooseTip, (ctx, { params, body }) => chooseTip(ctx, params.till, body.tipFils))
  implement(api.menuBoards, (ctx) => menuBoards(ctx))
  implement(api.saveMenuBoard, (ctx, { params, body }) => saveMenuBoard(ctx, params.id, body))
  implement(api.removeMenuBoard, (ctx, { params }) => removeMenuBoard(ctx, params.id))
  implement(api.menuBoard, (ctx) => shownOnBoard(ctx))
  implement(api.displayTills, (ctx) => displayTills(ctx))

  implement(api.replaceable, (ctx) => replaceable(ctx))
  implement(api.takeOverDevice, (ctx, { body }) => takeOverDevice(ctx, body))
  implement(api.spares, (ctx) => spares(ctx))
  implement(api.becomeSpare, (ctx, { body }, http) => becomeSpare(ctx, http, body))
  implement(api.endSpare, (ctx, { params, body }) => endSpare(ctx, params.id, body.pin))

  implement(api.buzzers, (ctx) => buzzers(ctx))
  implement(api.giveBuzzer, (ctx, { params, body }) => giveBuzzer(ctx, params.id, body.number))
  implement(api.ringBuzzer, (ctx, { body }) => ringBuzzer(ctx, body.number))

  implement(api.bridgeHello, (ctx, { body }) => hello(ctx, body))
  implement(api.bridgeJobs, (ctx) => claimJobs(ctx))
  implement(api.bridgeResult, (ctx, { params, body }) => report(ctx, params.id, body))
}
