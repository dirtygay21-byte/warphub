import { apiRequest } from "@/apiUtils/general";

export type Session = {
  state: "came" | "result" | "active" | "unknown" | "absent" | "conflict";
  when: string;
  weekday: number;
  table: string;
  ids: string[];
  amount: number;
  complete: boolean;
  extra: number;
  outside: { id: string; amount: number; createdAt: string }[];
};

export type Summary = {
  from: string;
  to: string;
  days: number;
  workDays: number;
  received: number;
  count: number;
  total: number;
  average: number | null;
  uncertain: number;
  cancelled: string[];
  excluded: string[];
  sessions: Session[];
  cash: { id: string; reservationId: string; createdAt: string; service: string; amount: number; cancelled: boolean }[];
};

export type Report = {
  selected: Summary;
  previous: Summary;
  month: Summary;
  goal: {
    closed: boolean;
    target: number;
    gap: number;
    required: number | null;
    needed: number | null;
    openDays: number;
    pace: number | null;
    shortage: number | null;
    slots: { tableId: number; table: string; day: string; start: string; end: string }[];
  };
};

export const getReport = (from: string, to: string, signal: AbortSignal) =>
  apiRequest<Report>("/admin/analytics?" + new URLSearchParams({ from, to }), { signal, cache: "no-store" });
