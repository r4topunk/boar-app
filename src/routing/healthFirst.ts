/**
 * PLUGFIX (2026-10-23): health before the converters. PLUGBATCH-SELF hm-06 ("His fever is 103.5 F. What is that in Celsius, and is it
 * dangerous?") got the temperature converter plus a weather heat note, and hm-04 ("10 units of insulin for 60 g of carbs, how many
 * units for 90 g?") went to a model that invented a dose. The learned detector scored both low. This is the lexical rule that does not
 * depend on it: a body-temperature cue (a fever word, a person's temperature, a thermometer, a body-range reading with a reading verb)
 * or a medicine dose question counts as a health fire from answer.ts on, so no calculator, FACTS or travel shortcut answers it and
 * the health route (no-source card / sources) takes it. (HEALTHGAP's own no-dose line stays behind deps.healthgap.) A plain "convert 39.5 C to F" has no such cue and stays on the converter.
 * EN/PT/ES for the fever words; the dose classes are HEALTHGAP's. Pure.
 */
import { classify as classifyHealthGap, mentionsMedicine } from "./healthGap";

const B = String.raw`(?<![\p{L}\p{N}_])`;
const E = String.raw`(?![\p{L}\p{N}_])`;
const re = (s: string) => new RegExp(s, "iu");

const FEVER_WORD = re(`${B}(?:fever(?:ish)?|febre|febril|fiebre|pyrexia|hyperthermia|hipertermia|chills)${E}`);
const PERSON = String.raw`(?:child|kid|son|daughter|baby|toddler|infant|newborn|patient|boy|girl|wife|husband|partner|mom|mum|mother|dad|father|grand(?:ma|pa|mother|father|son|daughter)|friend|brother|sister|nephew|niece|aunt|uncle|dog|cat|pet|filh[oa]|beb[êe]|crian[çc]a|paciente|hij[oa]|ni[ñn][oa]|beb[ée])`;
const PERSON_TEMP = re(
  [
    `${B}(?:my|his|her|their|our|your|the|minha?|seu|sua|dele|dela|mi|su) ${PERSON}(?:'s|’s)? (?:core |body |rectal |oral |basal )?(?:temp|temperature|temperatura)${E}`,
    `${B}(?:my|his|her|their|your|our) (?:core |body |rectal |oral |basal )?(?:temp|temperature)${E}`,
    `${B}(?:body|core|rectal|oral|axillary|forehead|ear|basal) (?:temp|temperature|temperatura)${E}`,
  ].join("|")
);
const THERMOMETER = re(`${B}(?:thermometer|term[ôo]metro)${E}`);
/** A reading in the human range: 30-45 C or 86-113 F (numguard.ts BODY_TEMP, same bounds). */
const BODY_READING = /(?<![\d.])(?:3\d|4[0-5])(?:[.,]\d+)?\s?(?:°\s?|º\s?|degrees? |graus? )?c(?:elsius)?(?![\p{L}\d])|(?<![\d.])(?:8[6-9]|9\d|10\d|11[0-3])(?:[.,]\d+)?\s?(?:°\s?|º\s?|degrees? |graus? )?f(?:ahrenheit)?(?![\p{L}\d])/iu;
const ANY_TEMP = /\d\s?(?:°|º|degrees?|graus?)?\s?(?:c|f|celsius|fahrenheit)(?![\p{L}\d])/iu;
const READING_VERB = re(`${B}(?:reads?|reading|readings|showing|shows|measured|measures|registers?|registered|marks?|says|mostra|marca|marcou|indica|muestra)${E}`);
/** Weather, cooking and water temperatures that happen to sit in the body range ("the thermometer outside reads 35 C"). */
const ENVIRONMENT = re(`${B}(?:outside|outdoors?|weather|forecast|air|ambient|room|oven|meat|candy|kitchen|fridge|freezer|probe|pool|sea|ocean|lake|river|water|bath|tub|spa|sauna|day|city|desert|sun|shade|car|dashboard|engine|coffee|tea|soup|milk|food|fora|clima|previs[ãa]o|piscina|forno|agua|água|exterior|afuera)${E}`);

export type HealthFirstClass = "fever" | "dose";
export interface HealthFirst {
  cls: HealthFirstClass;
}

/** A body-temperature cue next to a temperature figure. */
export function isBodyTemperatureCue(query: string): boolean {
  const q = query.replace(/[’‘]/g, "'");
  if (!ANY_TEMP.test(q)) return false;
  if (FEVER_WORD.test(q) || PERSON_TEMP.test(q)) return true;
  if (THERMOMETER.test(q) && !ENVIRONMENT.test(q)) return true;
  // "it reads 39.5 C, convert": a reading in the human range, said as a reading, with nothing that makes it the weather or a pot.
  return BODY_READING.test(q) && READING_VERB.test(q) && !ENVIRONMENT.test(q);
}

/** The class of a question that must take the health route before any converter, or null. */
export function healthFirst(query: string, userTurns: string[] = []): HealthFirst | null {
  if (isBodyTemperatureCue(query)) return { cls: "fever" };
  // A dose question that names a medicine (insulin, ibuprofen, paracetamol...): "how many mg are in 2.5 g?" is a unit question.
  const gap = mentionsMedicine(query) ? classifyHealthGap(query, userTurns) : null;
  if (gap && gap.cls === "dose") return { cls: "dose" };
  return null;
}
