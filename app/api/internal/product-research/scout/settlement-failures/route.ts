export const dynamic = "force-dynamic";
export const maxDuration = 120;
import {
  isProductResearchRouteAuthorized,
  isProductResearchRouteEnabled,
  productResearchInternalError,
  productResearchJson,
  productResearchNotFound,
  productResearchUnauthorized,
} from "@/lib/productResearchObservationRouteAuth";
import {
  PRODUCT_RESEARCH_SCOUT_SECRET_ENV,
  PRODUCT_RESEARCH_SCOUT_SWITCH_ENV,
} from "@/lib/productResearchScoutCore";
import { proposeSettlementFailureFixes } from "@/lib/settlementFailureScout";

/**
 * The walker's 00:00 Brisbane step: the previous Brisbane day's refunded and
 * error-state settlements become Scout suggestions for the daily product agent.
 * Behind the Scout's own switch and secret; read-only on billing.
 */
export async function POST(req: Request) {
  if (!isProductResearchRouteEnabled(process.env, PRODUCT_RESEARCH_SCOUT_SWITCH_ENV))
    return productResearchNotFound();
  if (!isProductResearchRouteAuthorized(req, process.env, PRODUCT_RESEARCH_SCOUT_SECRET_ENV))
    return productResearchUnauthorized();
  try {
    const result = await proposeSettlementFailureFixes();
    return productResearchJson(
      result,
      !result.judged && result.reason === "model_failed" ? 502 : 200,
    );
  } catch (err) {
    return productResearchInternalError("product_research_settlement_failures", err);
  }
}
