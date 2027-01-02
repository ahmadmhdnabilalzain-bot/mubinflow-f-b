import type { HoldChange, Tab, TabInput } from "@mubinflow/contracts";
import type { z } from "zod";
import type { Ctx } from "../../../platform/context.ts";
import { conflict, invalid, notFound } from "../../../platform/errors.ts";
import {
  addLines,
  cancelOrder,
  openOrder,
  orderView,
  repeatAndSend,
  setTables,
  settleShort,
} from "../../ordering/index.ts";
import { cardResult, startCard } from "../../payments/index.ts";
import { cardHold } from "../infrastructure/card-hold.ts";
import { openCheckOf, readSettings } from "./shared.ts";

const WALK_OUT = "Walk-out";

async function lockTab(ctx: Ctx, id: string) {
  const tab = await ctx.tx
    .selectFrom("nightlife.tab")
    .selectAll()
    .where("id", "=", id)
    .where("branchId", "=", ctx.branch)
    .forUpdate()
    .executeTakeFirst();
  if (!tab) throw notFound("Tab");
  return tab;
}

const stillOpen = (tab: { status: string }) => {
  if (tab.status !== "open") throw conflict("tab_closed", "This tab is closed");
};

export async function listTabs(ctx: Ctx): Promise<Tab[]> {
  const rows = await ctx.tx
    .selectFrom("nightlife.tab")
    .selectAll()
    .where("branchId", "=", ctx.branch)
    .where("status", "<>", "closed")
    .orderBy("openedAt")
    .execute();
  const tabs: Tab[] = [];
  for (const row of rows) {
    const view = await orderView(ctx, row.orderId);
    tabs.push({
      id: row.id,
      orderId: row.orderId,
      name: row.name,
      status: row.status as Tab["status"],
      tableNames: view.tableNames,
      totalFils: view.totals.totalFils,
      openFils: view.openFils,
      holdFils: row.holdFils,
      holdState: row.holdState as Tab["holdState"],
      overHold: row.holdState === "held" && view.openFils > row.holdFils,
      walkoutFils: row.walkoutFils,
      openedAt: row.openedAt,
    });
  }
  return tabs;
}

export async function openTab(ctx: Ctx, input: z.output<typeof TabInput>) {
  const { order, opened } = await openOrder(ctx, {
    channel: input.tableId ? "waiter" : "counter",
    tableIds: input.tableId ? [input.tableId] : [],
    customerName: input.name,
  });
  const existing = opened
    ? undefined
    : await ctx.tx
        .selectFrom("nightlife.tab")
        .select("id")
        .where("orderId", "=", order.id)
        .where("status", "=", "open")
        .executeTakeFirst();
  if (existing) return { id: existing.id, orderId: order.id };
  const id = ctx.newId();
  const name = input.name || `#${order.number}`;
  await ctx.tx
    .insertInto("nightlife.tab")
    .values({
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      orderId: order.id,
      name,
      openedAt: ctx.now.toISOString(),
    })
    .execute();
  if (input.card) await holdCard(ctx, id, input.card);
  await ctx.audit("nightlife.tab_opened", {
    entity: "tab",
    entityId: id,
    details: { name },
  });
  await ctx.live("nightlife");
  return { id, orderId: order.id };
}

/** Holds a card for a tab, or holds more on the one already there. */
export async function holdCard(
  ctx: Ctx,
  id: string,
  input: z.output<typeof HoldChange>,
): Promise<void> {
  const tab = await lockTab(ctx, id);
  stillOpen(tab);
  const { holdProvider } = await readSettings(ctx);
  const hold = cardHold(ctx.services, holdProvider);
  const authorised = await hold.authorise({
    amountFils: input.amountFils,
    approvalCode: input.approvalCode || null,
  });
  if (!authorised) {
    if (hold.name === "manual") {
      throw invalid(
        "approval_code_required",
        "Enter the approval code from the card terminal",
      );
    }
    throw conflict("card_declined", "The card was declined");
  }
  const held = tab.holdState === "held" ? tab.holdFils : 0;
  await ctx.tx
    .updateTable("nightlife.tab")
    .set({
      holdFils: held + input.amountFils,
      holdRef: authorised.ref,
      holdProvider: hold.name,
      holdState: "held",
    })
    .where("id", "=", id)
    .execute();
  await ctx.audit("nightlife.card_held", {
    entity: "tab",
    entityId: id,
    details: { name: tab.name, amountFils: input.amountFils },
  });
  await ctx.live("nightlife");
}

/** Given back by hand. With something still to pay, the held card is what stops a walk-out: a manager decides. */
export async function releaseByHand(ctx: Ctx, id: string): Promise<void> {
  const tab = await lockTab(ctx, id);
  if (
    !ctx.can("nightlife.manage") &&
    (await orderView(ctx, tab.orderId)).openFils > 0
  ) {
    throw conflict(
      "tab_unpaid",
      "The tab has not been paid: a manager gives the card back",
    );
  }
  await releaseTabHold(ctx, id);
}

export async function releaseTabHold(ctx: Ctx, id: string): Promise<void> {
  const tab = await lockTab(ctx, id);
  if (tab.holdState !== "held" || !tab.holdRef) return;
  const { holdProvider } = await readSettings(ctx);
  await cardHold(ctx.services, holdProvider).release(tab.holdRef);
  await ctx.tx
    .updateTable("nightlife.tab")
    .set({ holdState: "released" })
    .where("id", "=", id)
    .execute();
  await ctx.audit("nightlife.card_released", {
    entity: "tab",
    entityId: id,
    details: { name: tab.name },
  });
  await ctx.live("nightlife");
}

export async function moveTab(
  ctx: Ctx,
  id: string,
  tableId: string,
): Promise<void> {
  const tab = await lockTab(ctx, id);
  stillOpen(tab);
  await setTables(ctx, tab.orderId, [tableId]);
  await ctx.live("nightlife");
}

export async function addDrink(
  ctx: Ctx,
  id: string,
  menuItemId: string,
): Promise<void> {
  const tab = await lockTab(ctx, id);
  stillOpen(tab);
  await addLines(ctx, tab.orderId, {
    lines: [
      {
        menuItemId,
        qty: 1000,
        options: [],
        seat: null,
        course: 0,
        note: null,
        confirmAllergy: false,
      },
    ],
    send: true,
    confirmAllergy: false,
    holdCourses: [],
    rush: false,
  });
  await ctx.live("nightlife");
}

export async function repeatRound(ctx: Ctx, id: string): Promise<void> {
  const tab = await lockTab(ctx, id);
  stillOpen(tab);
  await repeatAndSend(ctx, tab.orderId);
  await ctx.live("nightlife");
}

/**
 * The guest left without paying. What the card holds is taken as a card payment. What is left stays open on the
 * bill, so that it can still be collected, and the table is freed.
 */
export async function walkOut(
  ctx: Ctx,
  id: string,
  approvalCode: string | null,
) {
  await ctx.allow("nightlife.manage");
  const tab = await lockTab(ctx, id);
  stillOpen(tab);
  const view = await orderView(ctx, tab.orderId);
  if (view.openFils <= 0)
    throw conflict("nothing_to_pay", "There is nothing to pay on this bill");

  let captured = 0;
  const check = openCheckOf(view);
  if (tab.holdState === "held" && tab.holdRef && check) {
    const { holdProvider } = await readSettings(ctx);
    const hold = cardHold(ctx.services, holdProvider);
    captured = Math.min(tab.holdFils, check.openFils);
    const { slip } = await hold.capture({
      ref: approvalCode || tab.holdRef,
      amountFils: captured,
    });
    const paymentId = ctx.newId();
    await startCard(ctx, check.id, {
      paymentId,
      amountFils: captured,
      tipFils: 0,
    });
    await cardResult(ctx, paymentId, "approved", slip);
  }
  const outstanding = view.openFils - captured;
  if (view.tableIds.length > 0 && outstanding > 0)
    await setTables(ctx, tab.orderId, []);
  await ctx.tx
    .updateTable("nightlife.tab")
    .set({
      status: outstanding > 0 ? "walked_out" : "closed",
      holdState: captured > 0 ? "captured" : tab.holdState,
      walkoutFils: outstanding,
    })
    .where("id", "=", id)
    .execute();
  await ctx.notify({
    kind: "nightlife.walkout",
    severity: "warning",
    permission: "nightlife.manage",
    params: { name: tab.name, outstandingFils: outstanding },
    link: "/pos/bar",
    dedupeKey: `nightlife.walkout:${id}`,
  });
  await ctx.audit("nightlife.walked_out", {
    entity: "tab",
    entityId: id,
    details: {
      name: tab.name,
      capturedFils: captured,
      outstandingFils: outstanding,
    },
  });
  await ctx.live("nightlife");
  return { capturedFils: captured, outstandingFils: outstanding };
}

/** A manager gives up on the rest of a walk-out. */
export async function writeOff(ctx: Ctx, id: string): Promise<void> {
  const tab = await lockTab(ctx, id);
  if (tab.status !== "walked_out")
    throw conflict("tab_not_walked_out", "This tab is not a walk-out");
  const view = await orderView(ctx, tab.orderId);
  if (view.status === "open") {
    if (view.paidFils === 0) {
      await cancelOrder(ctx, tab.orderId, { reason: WALK_OUT, made: true });
    } else {
      for (const check of view.checks.filter(
        (c) => c.status === "open" && c.openFils > 0,
      )) {
        await settleShort(ctx, check.id, WALK_OUT);
      }
    }
  }
  await ctx.tx
    .updateTable("nightlife.tab")
    .set({ status: "closed" })
    .where("id", "=", id)
    .execute();
  await ctx.audit("nightlife.written_off", {
    entity: "tab",
    entityId: id,
    details: { name: tab.name, amountFils: tab.walkoutFils },
  });
  await ctx.live("nightlife");
}
