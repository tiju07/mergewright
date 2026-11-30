/**
 * Shape of data/evals-summary.json, written by backend/evals/report.py from runs we executed and
 * committed. Imported at build time, so the evals page needs no API. Only the safety suite has
 * been run (with a scripted worst-case agent, no model); the page shows nothing else as a number.
 */
import raw from "@/data/evals-summary.json";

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
  safety?: SafetyResult;
  notes: string[];
}

export const EVALS = raw as EvalsSummary;
/** Where the safety numbers come from, relative to the repository root. */
export const SAFETY_SOURCE = "results/safety/scripted.json";
