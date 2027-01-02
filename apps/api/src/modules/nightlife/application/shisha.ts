import type {
  ShishaBoard,
  ShishaSession,
  ShishaStart,
} from "@mubinflow/contracts";
import type { z } from "zod";
import type { Ctx } from "../../../platform/context.ts";
import { conflict, invalid, notFound } from "../../../platform/errors.ts";
import { mayServe } from "../../compliance/index.ts";
import { readSettings } from "./shared.ts";

const addMinutes = (date: Date, minutes: number) =>
  new Date(date.getTime() + minutes * 60_000).toISOString();

const running = (ctx: Ctx) =>
  ctx.tx
    .selectFrom("nightlife.shishaSession")
    .selectAll()
    .where("branchId", "=", ctx.branch)
    .where("endedAt", "is", null)
    .orderBy("nextCoalAt")
    .execute();

export async function shishaBoard(ctx: Ctx): Promise<ShishaBoard> {
  const rows = await running(ctx);
  const rounds =
    rows.length === 0
      ? []
      : await ctx.tx
          .selectFrom("nightlife.coalRound")
          .select("sessionId")
          .where(
            "sessionId",
            "in",
            rows.map((r) => r.id),
          )
          .execute();
  const now = ctx.now.toISOString();
  const settings = await readSettings(ctx);
  const serving = await mayServe(ctx, { kind: "shisha" });
  const sessions: ShishaSession[] = rows.map((r) => ({
    id: r.id,
    label: r.label,
    flavour: r.flavour,
    seats: r.seats,
    startedAt: r.startedAt,
    endsBy: r.endsBy,
    nextCoalAt: r.nextCoalAt,
    coalRounds: rounds.filter((c) => c.sessionId === r.id).length,
    coalDue: r.nextCoalAt <= now,
    overTime: r.endsBy <= now,
  }));
  return {
    sessions,
    seatsUsed: rows.reduce((s, r) => s + r.seats, 0),
    seatLimit: settings.shishaSeats,
    flavours: settings.flavours,
    allowed: serving.allowed,
    reason: serving.reason,
  };
}

export async function startShisha(
  ctx: Ctx,
  input: z.output<typeof ShishaStart>,
): Promise<string> {
  const serving = await mayServe(ctx, { kind: "shisha" });
  if (!serving.allowed)
    throw conflict(`serve_${serving.reason}`, "Shisha may not be served now");
  if (!input.ageChecked) {
    throw invalid("age_not_checked", "Check that everyone is 18 or older");
  }
  const settings = await readSettings(ctx);
  if (settings.shishaSeats === 0) {
    throw invalid(
      "no_seat_limit",
      "Enter the number of seats on your shisha permit first",
    );
  }
  // Two people starting sessions cannot go past the permit together.
  await ctx.lock(`nightlife.shisha:${ctx.branch}`);
  const used = (await running(ctx)).reduce((s, r) => s + r.seats, 0);
  if (used + input.seats > settings.shishaSeats) {
    throw conflict("no_seats_left", "Your permit allows no more shisha seats", {
      free: Math.max(0, settings.shishaSeats - used),
    });
  }
  const id = ctx.newId();
  await ctx.tx
    .insertInto("nightlife.shishaSession")
    .values({
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      label: input.label,
      flavour: input.flavour,
      seats: input.seats,
      startedAt: ctx.now.toISOString(),
      endsBy: addMinutes(ctx.now, settings.sessionMinutes),
      coalEveryMinutes: settings.coalEveryMinutes,
      nextCoalAt: addMinutes(ctx.now, settings.coalEveryMinutes),
    })
    .execute();
  await ctx.audit("nightlife.shisha_started", {
    entity: "session",
    entityId: id,
    details: { label: input.label, seats: input.seats },
  });
  await ctx.live("nightlife");
  return id;
}

async function lockSession(ctx: Ctx, id: string) {
  const row = await ctx.tx
    .selectFrom("nightlife.shishaSession")
    .selectAll()
    .where("id", "=", id)
    .where("branchId", "=", ctx.branch)
    .forUpdate()
    .executeTakeFirst();
  if (!row) throw notFound("Session");
  if (row.endedAt) throw conflict("session_over", "This session is over");
  return row;
}

export async function coalDone(ctx: Ctx, id: string): Promise<void> {
  const session = await lockSession(ctx, id);
  await ctx.tx
    .insertInto("nightlife.coalRound")
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      sessionId: id,
      at: ctx.now.toISOString(),
      byName: ctx.actor.name,
    })
    .execute();
  await ctx.tx
    .updateTable("nightlife.shishaSession")
    .set({ nextCoalAt: addMinutes(ctx.now, session.coalEveryMinutes) })
    .where("id", "=", id)
    .execute();
  await ctx.live("nightlife");
}

export async function endShisha(ctx: Ctx, id: string): Promise<void> {
  await lockSession(ctx, id);
  await ctx.tx
    .updateTable("nightlife.shishaSession")
    .set({ endedAt: ctx.now.toISOString() })
    .where("id", "=", id)
    .execute();
  await ctx.live("nightlife");
}

/** Tells the floor once about each coal round that is due and about sessions past their time. */
export async function remindCoal(ctx: Ctx): Promise<void> {
  const now = ctx.now.toISOString();
  for (const session of await running(ctx)) {
    if (session.nextCoalAt <= now) {
      await ctx.notify({
        kind: "nightlife.coal",
        permission: "nightlife.floor",
        params: { name: session.label },
        link: "/pos/shisha",
        dedupeKey: `nightlife.coal:${session.id}:${session.nextCoalAt}`,
      });
    }
    if (session.endsBy <= now) {
      await ctx.notify({
        kind: "nightlife.session_over",
        permission: "nightlife.floor",
        params: { name: session.label },
        link: "/pos/shisha",
        dedupeKey: `nightlife.session_over:${session.id}`,
      });
    }
  }
}
