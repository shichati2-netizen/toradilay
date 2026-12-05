export type QuotaUsageBasis = "characters" | "credits";

export interface QuotaSettings {
  metric: "characters";
  usageBasis?: QuotaUsageBasis;
  charactersPerCredit?: number | null;
  revision: string;
  monthLabel: string;
  enabled: boolean;
  sourceId: string;
  institutionUnits: number;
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
  | {
      enabled: true;
      month: string;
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
