export type QuotaUsageBasis = "characters" | "credits";

export interface QuotaSettings {
  metric: "characters";
  usageBasis?: QuotaUsageBasis;
  charactersPerCredit?: number | null;
  revision: string;
  monthLabel: string;
  resetEpoch?: string;
  enabled: boolean;
  requireScanOverageDeclaration?: boolean;
  verifyOverageNedarim?: boolean;
  sourceId: string;
  institutionUnits: number;
  monthlyCreditPurchase?: number | null;
  personalUnits: number;
  alerts: number[];
  overrides: Record<string, { units: number | null; sourceName: string }>;
}

export interface QuotaBalance {
  used: number;
  limit: number;
  remaining: number;
  percent: number | null;
  reached: boolean;
  alerts: number[];
}

export type StudentQuota =
  | { enabled: false }
  | { enabled: true; pendingAssociation: true }
  | { enabled: true; declarationBlocked: true }
  | {
      enabled: true;
      month: string;
      scanOverageMonth?: string | null;
      studentName?: string;
      usageBasis?: QuotaUsageBasis;
      charactersPerCredit?: number | null;
      usageNote?: string;
      balance: QuotaBalance;
    };

export const CHARACTERS_PER_UNIT = 1000;

export interface QuotaStudentMatch {
  id: string;
  name: string;
  limit: number;
  hasPersonalLimit?: boolean;
  balance: QuotaBalance | null;
}


export interface QuotaAlerts {
  enabled: boolean;
  monthLabel: string;
  usageBasis: QuotaUsageBasis;
  overages: Array<{ id: string; name: string; used: number; limit: number; alertId?: string; unread?: boolean }>;
  unlinked: Array<{ name: string; month: string; monthLabel: string; used: number; duplicate: boolean; alertId?: string; unread?: boolean }>;
}
