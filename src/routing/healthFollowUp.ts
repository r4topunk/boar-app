/**
 * HFUFIX: a health follow-up whose topic lives in the history keeps the health route.
 * A short follow-up ("how do I prevent it?", "e como previne?") whose condition the last two user turns name
 * (conversationCondition) and whose own words name no other topic is routed like the standalone question with the
 * condition spelled out: same health flag, same card lookup, same safety line. No health content is added here.
 * The follow-up rule below (STOP .. isFollowUp) is copied VERBATIM from FOLLOWQ-G (src/routing/followUpQuery.ts, rule from
 * rnd/research/coordinator/arms/followq/tools/mkreq.py), no retuning.
 */
import { regexCondition, conversationCondition } from "./conditionCards";
import { isHealthQuestion } from "./context";

export interface FollowUpTurn {
  role: string;
  text: string;
}

const STOP = new Set(
  `about above after again also another because before being between could does doing during each either else enough every from further had has have having here hers
into just like more most much must myself need never none only other ours over same shall should since some such tell than that their theirs them then there these they this those
through under until upon very want what when where which while whom whose will with would your yours explain explains please thanks thank mean means know tell give show make
people thing things something anything everything might maybe really actually still around first second last long short quick quickly best good great better often usually
sobre antes depois ainda tambem também porque quando onde quem qual quais quanto quanta quantos quantas como esse essa esses essas isso isto aquele aquela aquilo desse dessa disso nesse nessa
pelo pela pelos pelas entre ate até para pois pode podem posso fazer faço fala falar fale explica explique favor obrigado obrigada valeu agora sempre nunca muito muita muitos muitas
todo toda todos todas outro outra outros outras mesmo mesma coisa coisas alguma algum alguns algumas nenhum nenhuma melhor melhores maior menor primeiro primeira ultimo última
cuando donde quien quién cual cuál cuales cuanto cuánto cuantos como cómo ellos ellas esto estos estas esos esas aquel aquella sobre antes despues después todavia todavía porque
puede pueden puedo hacer hago habla hablar explica explícame favor gracias ahora siempre nunca mucho mucha muchos muchas todo toda todos todas otro otra otros otras mismo misma cosa cosas
algun algún alguna algunos algunas ningun ningún ninguna mejor mejores mayor menor primero primera ultimo último
dónde cuántos cuántas cuánto cuánta tiene tienen háblame hablame recomiéndame recomiendame tradúcelo`.split(/\s+/)
);
const PRON_EN = "it|its|they|them|their|theirs|that|this|those|these|there|he|him|his|she|her|hers|ones?|else|same|such|former|latter";
const PRON_PT = "ele|ela|eles|elas|dele|dela|deles|delas|nele|nela|isso|isto|esse|essa|esses|essas|desse|dessa|disso|nisso|aquilo|aquele|aquela|lá|aí|ali|mesmo|outro|outra|outros|outras|disso|daí";
const PRON_ES = "él|ella|ellos|ellas|eso|esto|ese|esa|esos|esas|allí|allá|ahí|le|les|otra|otro|otros|otras|parecida|parecido|mismo|misma";
const OPENERS =
  "(?:¿|¡)?(?:e|and|y|but|mas|pero|then|so|also|ok(?:ay)?)(?![\\p{L}\\p{N}_])|(?:what|how) about(?![\\p{L}\\p{N}_])|e se(?![\\p{L}\\p{N}_])|y si(?![\\p{L}\\p{N}_])|and what(?![\\p{L}\\p{N}_])|e quanto(?![\\p{L}\\p{N}_])|e como(?![\\p{L}\\p{N}_])|e onde(?![\\p{L}\\p{N}_])|e quando(?![\\p{L}\\p{N}_])|e por que(?![\\p{L}\\p{N}_])|e o que(?![\\p{L}\\p{N}_])|e qual(?![\\p{L}\\p{N}_])|y cómo(?![\\p{L}\\p{N}_])|y dónde(?![\\p{L}\\p{N}_])|y cuánto(?![\\p{L}\\p{N}_])";
const PRON = new RegExp(`(?<![\\p{L}\\p{N}_])(?:${PRON_EN}|${PRON_PT}|${PRON_ES})(?![\\p{L}\\p{N}_])`, "iu");
const OPEN = new RegExp(`^\\s*(?:${OPENERS})`, "iu");
const WORD = /[\p{L}\p{N}_][\p{L}\p{N}_\-.']*/gu;

function entities(t: string): string[] {
  const out: string[] = [];
  (t.match(WORD) ?? []).forEach((raw, i) => {
    const w = raw.replace(/^[.']+|[.']+$/g, "");
    if (!w) return;
    const upperInitial = /^\p{Lu}/u.test(w) && i > 0;
    const allCaps = [...w].length >= 2 && /^\p{L}+$/u.test(w) && w === w.toUpperCase() && w !== w.toLowerCase();
    if ((upperInitial || allCaps || /\p{Nd}/u.test(w) || /[\p{L}\p{N}_]-[\p{L}\p{N}_]/u.test(w)) && [...w].length > 1 && !STOP.has(w.toLowerCase())) out.push(w);
  });
  return out;
}

export function isFollowUp(query: string, turns: readonly FollowUpTurn[] | undefined | null): boolean {
  if (!(turns ?? []).some((t) => t.role === "user")) return false;
  if (entities(query).length) return false;
  return PRON.test(query) || OPEN.test(query);
}

/**
 * The condition a health follow-up refers to, or null when the rule does not apply. Applies only when the message is a
 * follow-up (FOLLOWQ rule), is not already a health question on its own, names no condition itself, and a single card
 * condition is recovered from the last two user turns.
 */
export function recoverHealthFollowUp(query: string, turns: readonly FollowUpTurn[] | undefined | null): string | null {
  if (!isFollowUp(query, turns)) return null;
  if (isHealthQuestion(query) || regexCondition(query) !== null) return null;
  const users = (turns ?? []).filter((t) => t.role === "user").map((t) => t.text).slice(-2);
  const { condition } = conversationCondition(query, users);
  return condition && condition !== "MULTI" ? condition : null;
}
