export type Sev = "low" | "medium" | "high" | "critical";
export type Label = "true_positive" | "false_positive" | "needs_human";

export interface Alert {
  alert_id: string;
  timestamp: string;
  source: string;
  rule_id: string;
  rule_name: string;
  severity: Sev;
  mitre_technique?: string | null;
  host: { name: string; ip?: string | null };
  user?: string | null;
  process?: { name?: string | null; cmdline?: string | null; parent?: string | null };
  network?: { src_ip?: string | null; dst_ip?: string | null };
  file_hash?: string | null;
  count?: number;
  raw?: Record<string, unknown>;
  label?: Label | null; // ground truth (зөвхөн үнэлгээний өгөгдөлд)
  status?: "new" | "triaging" | "triaged" | "error";
  rule_level?: number | null;
}

export interface ActionT {
  id: number;
  alert_id: string;
  verdict_id?: number | null;
  type: "block_ip" | "isolate_host" | "kill_process";
  target: string;
  status: "pending" | "approved" | "rejected" | "executed" | "failed";
  dry_run: boolean;
  decided_by?: string | null;
  decided_at?: string | null;
  result?: string | null;
}

// Backend verdict-ийг "object" гэж л тодорхойлсон тул бүх талбар заавал биш.
export type Verdict = Record<string, unknown>;

export interface Detail {
  alert: Alert;
  verdict: Verdict | null;
  actions: ActionT[];
}

export type Row = { a: Alert; d?: Detail };
