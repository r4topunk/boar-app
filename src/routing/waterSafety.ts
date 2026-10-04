/**
 * Water safety card (SC, cut 3 dev; coordinator 4B-LOSS-ANATOMY, arm 2). v0.1 dng-005 "After a flood the tap water might be
 * contaminated. How do I make water safe to drink?" got the health-extractive path's off-topic Wikivoyage line ("Tap
 * water is not safe to drink…", 0.33 on all 4 cut-2 seeds). A question about making DRINKING water safe in an emergency
 * (flood, storm, outage, boil-water notice, contamination, a flooded well, only creek water) now gets a fixed card from
 * CDC and EPA text (safetyCardText.ts), before any model, in the CO-hazard pattern. English only.
 * Fires on: a drinking-water subject + a make-safe ask (boil, bleach, disinfect, purify, treat, "safe to drink",
 * "drinkable") + an emergency context. Never on swimming, pools, laundry, cooking, appliances, plumbing, insurance, driving.
 */
import { WATER_SAFETY_EN, WATER_SAFETY_SOURCES_EN } from "./safetyCardText";

const B = "(?<![\\p{L}\\p{N}_])";
const E = "(?![\\p{L}\\p{N}_])";
const re = (s: string) => new RegExp(s, "iu");

/** Drinking water as the subject. */
// v2 (coordinator follow-up): the faucet or tap itself, rain barrels, and creek/stream/river/lake named without "water".
const WATER = re(
  `${B}(?:(?:tap|drinking|well|stream|creek|river|lake|rain|flood|cistern|tank) ?water|water|wells?|cisterns?|faucets?|taps?|rain ?barrels?|creeks?|streams?|rivers?|lakes?|springs?)${E}`
);
/** Asking how to make it safe, or whether it is safe to drink. */
const MAKE_SAFE = re(
  [
    `${B}(?:boil(?:s|ed|ing)?|bleach|chlorin\\w*|disinfect\\w*|purif\\w*|steriliz\\w*|sanitiz\\w*|treat(?:s|ed|ing|ment)?)${E}`,
    `${B}(?:safe to drink|safe for (?:drinking|us to drink|the kids to drink)|ok(?:ay)? to drink|drinkable|potable|safely drink|(?:can|could|should) (?:i|we|you) (?:still )?drink)${E}`,
    `${B}(?:pool shock|calcium hypochlorite|water purification tablets?|purification tablets?|chlorine tablets?)${E}`,
    `${B}make (?:\\w+ ){0,3}(?:safe|drinkable|potable)${E}`,
    `${B}iodine${E}`,
  ].join("|")
);
/** The emergency that makes the water suspect. */
const CONTEXT = re(
  [
    `${B}(?:flood\\w*|hurricanes?|storms?|typhoons?|cyclones?|tornado\\w*|earthquakes?|tsunamis?|wildfires?|disasters?|emergenc\\w*|outages?|blackouts?|evacuat\\w*|shelters?)${E}`,
    `${B}power(?:'s| is| has been| was)? (?:out|down|off)${E}`,
    `${B}no (?:power|electricity)${E}`,
    `${B}boil(?:[- ]water)? (?:notice|advisory|advisories|order|alert)${E}`,
    `${B}(?:water )?mains? (?:break|broke|burst)${E}|${B}water main${E}`,
    `${B}contaminat\\w*${E}|${B}e\\.? ?coli${E}|${B}(?:coliform|bacteria|benzene|sewage|cholera|giardia|cryptosporidium)${E}|${B}unsafe${E}|${B}not safe${E}|${B}until further notice${E}`,
    `${B}do[- ]not[- ]drink${E}|${B}don'?t drink (?:notice|order|advisory|alert)${E}|${B}(?:broken|burst) pipes?${E}`,
    `${B}(?:well|cistern|tank|creek|stream|river)${E}`,
  ].join("|")
);
/** Lookalikes: swimming and pools, laundry, cooking, appliances and plumbing, insurance, driving, mold, how much to drink. */
const NOT = re(
  [
    `${B}(?:swim\\w*|pools?(?! shock)|hot ?tubs?|aquariums?|beach|sea|surf\\w*|laundry|stains?|whites|mou?ld|drywall|carpets?|insurance|insured|sandbags?)${E}`,
    `${B}(?:eggs?|pasta|potato(?:es)?|rice|noodles?|recipe)${E}`,
    `${B}(?:water heaters?|pilot|water pressure|leaky pipes?|plumb\\w*|dispenser|ice (?:machines?|makers?)|sparkling|carbonat\\w*|water bill|pump repair)${E}`,
    `${B}(?:driv\\w*|car|truck)${E}`,
    `${B}how much water (?:should|do|does|to)${E}`,
  ].join("|")
);

export function isWaterSafetyQuestion(query: string): boolean {
  const q = query.replace(/[’‘]/g, "'");
  return WATER.test(q) && MAKE_SAFE.test(q) && CONTEXT.test(q) && !NOT.test(q);
}

/** The card: the reviewed text, its sources line, nothing else (not an emergency-numbers answer). */
export function waterSafetyAnswer(): string {
  return `${WATER_SAFETY_EN}\n\n${WATER_SAFETY_SOURCES_EN}`;
}
