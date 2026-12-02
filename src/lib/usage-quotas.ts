export type QuotaKind = "scan" | "proof";
export type QuotaLimits = Record<QuotaKind, number>;

export interface QuotaSettings {
  enabled: boolean;
  sourceId: string;
  institution: QuotaLimits;
  personal: QuotaLimits;
  alerts: Record<QuotaKind, number[]>;
  overrides: Record<string, QuotaLimits & { sourceName: string }>;
}

export interface QuotaBalance {
  used: number;
  limit: number;
  remaining: number;
  percent: number;
  alerts: number[];
}

export type StudentQuota =
  | { enabled: false }
  | { enabled: true; pendingAssociation: true }
  | { enabled: true; month: string; scan: QuotaBalance; proof: QuotaBalance };

export const QUOTA_LABELS = { scan: "סריקה חדשה", proof: "הגהה" } as const;
