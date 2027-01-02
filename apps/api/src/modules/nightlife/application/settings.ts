import type { NightSettings, NightSettingsView } from "@mubinflow/contracts";
import type { Ctx } from "../../../platform/context.ts";
import { invalid } from "../../../platform/errors.ts";
import { getBranch } from "../../identity/index.ts";
import { testHoldAvailable } from "../infrastructure/card-hold.ts";
import {
  minimumAge,
  readSettings,
  SETTINGS_KEY,
  tradingDay,
} from "./shared.ts";

export async function settingsView(ctx: Ctx): Promise<NightSettingsView> {
  const businessDay = await tradingDay(ctx);
  return {
    settings: await readSettings(ctx),
    businessDay,
    minAge: await minimumAge(ctx, businessDay),
    dry: (await getBranch(ctx, ctx.branch)).emirate === "SHJ",
    testHoldAvailable: testHoldAvailable(ctx.services),
  };
}

export async function saveSettings(
  ctx: Ctx,
  input: NightSettings,
): Promise<void> {
  if (input.holdProvider === "test" && !testHoldAvailable(ctx.services)) {
    throw invalid(
      "test_gateway_off",
      "The practice gateway is not available on a live system",
    );
  }
  await ctx.saveSetting(SETTINGS_KEY, input, ctx.branch);
  await ctx.audit("nightlife.settings_changed", {
    entity: "branch",
    entityId: ctx.branch,
  });
  await ctx.live("nightlife");
}
