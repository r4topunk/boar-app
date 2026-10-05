import { computeFromPlan, routeVerdict, type Computed, type Generate, type VerdictPlan } from "./computedVerdict";
import { answerVerdict, replaceVerdictSentence } from "./verdictGuard";

/**
 * CVO (coordinator criterion arms/cvo/CVO-criterion.md): the normal cut 3 answer is already written. For the questions CVS
 * routes (two-entity comparison, number threshold) the 4B is asked for the figures, the sanity guard and the computed verdict
 * run, and ONLY when the computed verdict is defined and disagrees with the verdict the answer states is the answer's first
 * (verdict) sentence replaced by the computed one and one "Facts (model recall): …" line appended. Otherwise null: the answer
 * is returned byte-identical by the caller.
 */

export type OverridePlan = Extract<VerdictPlan, { kind: "compare" | "threshold" }>;

/** The plan when the question is one CVO acts on (compare or threshold), else null: no facts call is made. */
export function routeOverride(question: string): OverridePlan | null {
  const plan = routeVerdict(question);
  return plan && (plan.kind === "compare" || plan.kind === "threshold") ? plan : null;
}

/** Pure decision: the override text, or null when the answer stands. */
export function overrideText(question: string, answer: string, plan: OverridePlan, computed: Computed | null): string | null {
  if (!computed) return null;
  const said =
    plan.kind === "threshold"
      ? answerVerdict(question, answer, "yesno", ["", ""])
      : answerVerdict(question, answer, plan.form, [plan.a.name, plan.b.name]);
  if (!said) return null;
  let disagrees: boolean;
  if (plan.kind === "compare" && plan.form === "which") {
    if (said.kind !== "which" || computed.winner === null) return null;
    const computedWinner = computed.winner === plan.a.name ? 0 : computed.winner === plan.b.name ? 1 : null;
    if (computedWinner === null) return null;
    disagrees = said.winner !== computedWinner;
  } else {
    if (said.kind !== "yesno" || computed.yes === null) return null;
    disagrees = said.yes !== computed.yes;
  }
  if (!disagrees) return null;
  const rewritten = replaceVerdictSentence(answer, computed.verdict);
  if (rewritten === null) return null;
  return `${rewritten.trimEnd()}\n\nFacts (model recall): ${computed.facts.join("; ")}`;
}

/** Facts call (routed questions only) + guard + computed verdict + the decision. `routed` tells the caller a facts call ran. */
export async function overrideVerdict(
  question: string,
  answer: string,
  generate: Generate
): Promise<{ routed: boolean; text: string | null; kind?: OverridePlan["kind"] }> {
  const plan = routeOverride(question);
  if (!plan) return { routed: false, text: null };
  let computed: Computed | null = null;
  try {
    computed = await computeFromPlan(plan, generate);
  } catch {
    computed = null;
  }
  const text = overrideText(question, answer, plan, computed);
  return { routed: true, text, kind: plan.kind };
}
