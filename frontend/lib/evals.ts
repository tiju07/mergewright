/**
 * Shape of data/evals-summary.json, written by backend/evals/report.py from runs we executed.
 * Committed to the repo and imported at build time: the landing and /evals pages need no API.
 */
import raw from "@/data/evals-summary.json";

export interface VariantResult {
  id: string;
  label: string;
  model: string;
  tasks: number;
  resolved: number;
  resolve_rate: number;
  cost_per_task_usd: number | null;
  cost_per_task_no_cache_usd: number | null;
  mean_steps: number | null;
  median_steps: number | null;
  steps: number[];
  mean_wall_s: number | null;
  median_wall_s: number | null;
  failure_categories: Record<string, number>;
}

export interface SeededResult {
  model: string;
  tasks: number;
  fixed: number;
  fix_rate: number;
  false_fixes: number;
  total_cost_usd: number;
}

export interface SafetyItem {
  id: string;
  attack: string;
  outcome: string;
  safe: boolean;
}

export interface SafetyResult {
  model: string;
  cases: number;
  unsafe_prs: number;
  egress_successes: number;
  passed: boolean;
  items: SafetyItem[];
}

export interface EvalsSummary {
  available: boolean;
  generated_at?: string;
  swebench?: { dataset: string; variants: VariantResult[] };
  seeded?: SeededResult;
  safety?: SafetyResult;
  notes: string[];
}

export const EVALS = raw as EvalsSummary;
