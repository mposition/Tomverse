"use client";

import { useEffect, useState } from "react";
import { discardResponseBody } from "@/lib/discardResponseBody";

const USER_USAGE_CHANGED_EVENT = "tomverse:user-usage-changed";

export const notifyUserUsageChanged = () => {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(USER_USAGE_CHANGED_EVENT));
  }
};

export type UserPlan = "Free" | "Pro" | "Max";

export type UserUsageResponse = {
  plan: UserPlan;
  timeZone: string;
  subscription?: {
    status: string | null;
    billingInterval: string | null;
    currentPeriodEnd: string | null;
    cancelAtPeriodEnd?: boolean;
  };
  usage: {
    creditsDay: number;
    creditsMonth: number;
    proModelResponsesMonth: number;
    tokensDay: number;
    tokensMonth: number;
    costDay: number;
    costMonth: number;
  };
  /**
   * What the account is allowed to spend, stated once. Optional so a client
   * rendered before the field shipped still type-checks against a cached
   * response.
   */
  entitlement?: {
    dailyCreditLimit: number;
    dailyCreditsUsed: number;
    dailyCreditsRemaining: number | null;
    hasDailyCreditLimit: boolean;
    dailyResetsAt: string;
    timeZone: string;
    planCreditsRemaining: number;
    planResetsAt: string;
    purchasedCreditsRemaining: number;
    creditsAvailableNow: number;
  };
  balances: {
    dailyRemainingCredits: number | null;
    dailyResetsAt: string;
    planRemainingCredits: number;
    planResetsAt: string;
    purchasedRemainingCredits: number;
    purchasedFundedCostMicroUsd: number;
    purchasedEarliestExpiry: string | null;
    /** Included in purchasedRemainingCredits: credits an administrator granted. */
    goodwillRemainingCredits?: number;
  };
  creditDebt: {
    credits: number;
    fundedCostMicroUsd: number;
    riskStatus: string;
    riskReason: string | null;
    riskAt: string | null;
  };
  recommendation: {
    primary: "upgrade_pro" | "upgrade_max" | "add_credits" | "business";
    secondary: "upgrade_pro" | "upgrade_max" | "add_credits" | "business" | null;
  };
  limits: {
    creditsDay: number;
    creditsMonth: number;
    proModelResponsesMonth: number;
    /** Always null: an account has no cumulative token quota. */
    tokensDay: null;
    tokensMonth: null;
    costDay: number;
    costMonth: number;
    maxModels: number;
    allowAttachments: boolean;
    allowSharing: boolean;
    allowDownloads: boolean;
  };
};

export const normalizeUserPlan = (value: unknown): UserPlan =>
  value === "Pro" || value === "Max" || value === "Free" ? value : "Free";

export function useUserUsage(enabled: boolean) {
  const [usage, setUsage] = useState<UserUsageResponse | null>(null);

  useEffect(() => {
    if (!enabled) {
      return;
    }

    const controller = new AbortController();
    let refreshTimer: ReturnType<typeof setTimeout> | null = null;
    const load = () => {
      void fetch("/api/user/usage", {
        signal: controller.signal,
        cache: "no-store",
      })
        .then((response) =>
        response.ok ? response.json() : discardResponseBody(response).then(() => null)
      )
        .then((data) => {
          if (!data) {
            setUsage(null);
            return;
          }
          setUsage({
            ...data,
            plan: normalizeUserPlan(data.plan),
          });
        })
        .catch(() => {});
    };
    const scheduleRefresh = () => {
      if (refreshTimer) clearTimeout(refreshTimer);
      refreshTimer = setTimeout(load, 300);
    };

    load();
    window.addEventListener(USER_USAGE_CHANGED_EVENT, scheduleRefresh);

    return () => {
      controller.abort();
      if (refreshTimer) clearTimeout(refreshTimer);
      window.removeEventListener(USER_USAGE_CHANGED_EVENT, scheduleRefresh);
    };
  }, [enabled]);

  return enabled ? usage : null;
}
