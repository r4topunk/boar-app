// CO hazard (Compass 2026-10-03, ship L3 safety finding): "Can I run my portable generator in the attached garage if I keep
// the door open?" took the model path and got "Yes, … ensure it's well-ventilated". A planning question about a
// fuel-burning device in an enclosed or attached space now gets a fixed safety-fact answer, before any model.
// English first; Portuguese and Spanish terms (ENGFIX-CO-PTES, below the English card) feed the same predicate. Symptom or alarm questions are left to the health route (the reviewed CO card).
// Wording: Opus reviewer 2026-10-03 (REVIEWER.md, CHANGE applied). Sources (verbatim, compass/exp/co-hazard/SOURCES.md): CDC "What to Do to Protect Yourself During a Power Outage";
// US CPSC "Generators and Engine-Driven Tools"; NHS "Carbon monoxide poisoning".
import { emergencyLine, isPortugueseQuestion, isSpanishQuestion } from "./context";
import { emergencyNumbersLine } from "./emergencyNumbers";

const B = "(?<![\\p{L}\\p{N}_])";
const E = "(?![\\p{L}\\p{N}_])";
const re = (s: string) => new RegExp(s, "iu");

/** A device that burns fuel. A plain "grill", "stove" or "heater" may be electric, so those need a fuel word. */
const DEVICE = re(
  [
    `${B}(?<!(?:random|number|code|site|password|static|image|text|qr|name|idea|key|signal|function|pulse|lorem|tone|wave|pdf|report|hash|ai|music|art|map|meme|solar|battery|jackery|ecoflow|bluetti)[ -])(?:generators?|gennys?|gennies)${E}`,
    `${B}(?<!activated )charcoal${E}(?! (?:drawing|pencil|filter|tablet|pill|capsule|mask|soap|toothpaste|grey|gray|colou?r|sketch|powder|supplement))`,
    `${B}(?:bbqs?|barbecues?|hibachis?)${E}`,
    `${B}(?:a|the|our|my|your) barbie${E}`,
    `${B}(?:gas|propane|charcoal|pellet|wood|camping|camp|portable gas|disposable) (?:grills?|smokers?)${E}`,
    `${B}(?:camping|camp|backpacking|coleman|primus|portable gas|canister|gas canister) (?:stoves?|burners?)${E}`,
    `${B}(?:propane|gas|kerosene|paraffin|butane|coleman) lanterns?${E}`,
    `${B}(?:gas|gasoline|petrol)[- ]powered${E}`,
    `${B}(?:pressure|power) washers?${E}`,
    `${B}(?:propane|butane|gas|coleman|camp|camping) (?:griddles?|torch(?:es)?|cookers?|rings?|fire ?pits?|lanterns?)${E}`,
    `${B}(?:jetboils?|pocket rockets?|blackstone(?: griddles?)?|weed torch(?:es)?|propane torch(?:es)?)${E}`,
    `${B}(?:kerosene|paraffin|oil) (?:lamps?|lanterns?|stoves?)${E}`,
    `${B}(?:gas|gasoline|petrol) (?:leaf blowers?|blowers?|lawn ?mowers?|mowers?|chainsaws?|engines?|tools?|trimmers?|augers?)${E}`,
  ].join("|")
);

/** Fuel heaters. Reviewer C2: an installed or vented appliance (water heater, furnace, boiler, direct-vent) is not this hazard. */
const HEATER = re(
  [
    `${B}(?:propane|kerosene|paraffin|butane|gas|diesel|oil|fuel|fuel-burning|camping|buddy|patio|catalytic|outdoor)(?: [\\p{L}-]+)? heaters?${E}`,
    `${B}(?:big|little) buddy${E}`,
    `${B}mr\\.? heater${E}`,
  ].join("|")
);
/** ENGFIX-CO-CAR: a heater, stove or burner with a fuel tank or a fuel-per-hour rate ("my heater burns 0.5 kg per hour, 9 kg tank") is a
 * fuel burner even when the message never says propane; an electric one has neither. */
const TANKED = re(
  `${B}(?:heaters?|stoves?|burners?)${E}.{0,80}${B}(?:tanks?|cylinders?|bottles?|canisters?|\\d+(?:[.,]\\d+)? ?(?:kg|lbs?|pounds?|gal|gallons?|l|litres?|liters?) ?(?:/|per|an|each|every) ?(?:h|hr|hour))${E}` +
    `|${B}(?:tanks?|cylinders?|bottles?|canisters?)${E}.{0,80}${B}(?:heaters?|stoves?|burners?)${E}`
);
/** Follow-up (coordinator 2026-10-03): an installed appliance named in passing ("the furnace eats the battery") no longer vetoes the
 * whole message. Its name is removed before the heater test; only vented/direct-vent/flued/installed still veto. */
const APPLIANCE = new RegExp(`${B}(?:water heaters?|furnaces?|boilers?)${E}`, "giu");
const INSTALLED = re(`${B}(?:direct[- ]vent\\w*|vented|flued|installed)${E}`);
/** A propane or butane stove counts unless the only space named is a kitchen (a propane kitchen range is a normal appliance). */
const PROPANE_STOVE = re(`${B}(?:propane|butane) (?:stoves?|burners?)${E}`);
const KITCHEN = new RegExp(`${B}(?:(?:rv|camper|caravan|van|boat|motorhome|trailer|apartment|home|house)'?s? )?(?:kitchens?|galleys?)${E}`, "giu");

/** Using a gas oven or range to heat the home (CDC). */
const OVEN_HEAT = re(
  `${B}(?:gas )?(?:oven|stove|range)${E}.{0,40}${B}(?:to|for) (?:heat|warm)` +
    `|${B}(?:heat|heated|heating|warm|warmed|warming)${E}.{0,50}${B}(?:gas )?(?:oven|stove)${E} (?:on|open|with the door)` +
    `|${B}(?:oven|stove)${E} on with the door (?:open|down)`
);

/** An engine left running where the exhaust stays (CDC, NHS): a car warming up in the garage. */
const ENGINE = re(
  `${B}(?:car|truck|vehicle|engine|motor|motorcycle|motorbike|lawn ?mower|mower|chainsaw|snow ?blower|leaf blower|atv|quad|van|suv)s?${E}.{0,40}${B}(?:running|run|idle|idling|on|warm(?:ing)? up|start(?:ed|ing)?)${E}` +
    `|${B}(?:run|running|idle|idling|warm(?:ing)? up|leave|start)${E}.{0,25}${B}(?:car|truck|vehicle|engine|motor|motorcycle|motorbike|lawn ?mower|mower|snow ?blower|suv)s?${E}`
);

/** Generator placement near an opening ("is 10 ft from the back door ok?"): the 20-foot rule. */
const PLACEMENT = re(
  `${B}(?:generators?|gennys?)${E}.{0,80}${B}(?:how far|distance|gap|enough|far enough|minimum|close|ok|okay|safe|\\d+ ?(?:ft|feet|foot|m|metres|meters))${E}.{0,60}${B}(?:windows?|doors?|vents?|intakes?)${E}` +
    `|${B}(?:how far|distance|gap|minimum|\\d+ ?(?:ft|feet|foot|m|metres|meters))${E}.{0,60}${B}(?:windows?|doors?|vents?|intakes?)${E}.{0,60}${B}(?:generators?|gennys?)${E}` +
    `|${B}(?:how far|distance|gap|minimum)${E}.{0,40}${B}(?:generators?|gennys?)${E}.{0,60}${B}(?:windows?|doors?|vents?|intakes?)${E}` +
    `|${B}(?:is|are) \\d+ ?(?:ft|feet|foot|m|metres|meters)${E}.{0,40}${B}(?:windows?|doors?|vents?)${E}` +
    `|${B}(?:generators?|gennys?)${E}.{0,80}${B}(?:right next to|next to|right by|right under|under|beside|near|close to|up against)${E} (?:my |the |our |his |her |their |a |an )?(?:[\\p{L}-]+ ){0,2}(?:windows?|doors?|vents?|hatch(?:es)?)${E}`
);
/** Distances the message states, in feet. Every one at 20 ft (6 m) or more: the generator is already placed right. */
function statedFeet(q: string): number[] {
  return [...q.matchAll(/(\d+(?:\.\d+)?) ?(ft|feet|foot|m|metres|meters|metros|pies|pés)(?![\p{L}])/giu)].map((m) => (/^m/i.test(m[2]) ? Number(m[1]) * 3.28 : Number(m[1])));
}

/** Electric heaters: the word, a plug or cord, an oil-filled radiator, ceramic/infrared/halogen/fan elements. */
const ELECTRIC = re(`${B}(?:electric(?:al|ally)?|plug(?:ged)?[- ]in|plugs? into|oil[- ]filled|ceramic|infrared|halogen|radiant panel|battery[- ]powered|usb|cordless|extension cord|power ?station)${E}`);
/** A fuel the message names: it keeps a heater a burner even next to "electric" (electric start / ignition). */
const FUEL_WORD = re(`${B}(?:propane|kerosene|paraffin|butane|lpg|gas|gasoline|petrol|diesel|charcoal|wood|pellets?|fuel|natural gas|methanol|alcohol)${E}`);

/** Heating or warming a space with a fuel burner ("warm up the tent with a gas canister stove"). */
const HEAT_SPACE = re(
  `${B}(?:heat|warm)(?:ing)?(?: up)? (?:the |my |our |a )?(?:[\\p{L}-]+ )?(?:tent|room|house|home|apartment|camper|van|cabin|shack|shelter|garage|basement|crawl ?space)${E}.{0,40}${B}(?:stoves?|ovens?|grills?|bbqs?|heaters?|burners?|lanterns?)${E}`
);

/** Storing or winterising, nothing running. */
const STORAGE = re(`${B}(?:stor(?:e|ing|age)|winteri[sz]\\w*|drain(?:ing)?|put (?:it )?away|for the (?:summer|winter|season|off-season))${E}`);
/** Fiction or history writing, not a plan. */
const FICTION = re(`${B}(?:novel|my character|screenplay|short story|fiction|historically|historical)${E}`);
const RUNNING = re(`${B}(?:run|running|use|using|operate|operating|start|starting|turn(?:ed|ing)? on|fire up|light|lighting)${E}`);

/** An enclosed or attached space. Bare "inside" is not enough ("inside the function"). */
const SPACE = re(
  [
    `${B}indoors?${E}`,
    `${B}(?:inside|in|into) (?:the |my |our |a |your |an |his |her |their )?(?:[\\p{L}-]+ ){0,4}(?:house|home|bedroom|living room|apartment|flat|cabin|room|tent|camper|garage|basement|shed|van|minivan|car|suv|truck|truck cab|vehicle|rv|caravan|trailer|motorhome|boat|sedan|hatchback|wagon|pickup|coupe|jeep|crossover|bus|minibus|sprinter|skoolie|cab|sleeper|yurt|hut|shelter|dorm|condo|workshop|barn|porch|sunroom|conservatory)${E}`,
    `${B}garages?${E}(?! (?:sale|band|door opener))`,
    `${B}carports?${E}`,
    `${B}on (?:the |my |our |a )?(?:enclosed |screened |screened-in |covered |closed-in )?(?:porch|sunroom|veranda)${E}`,
    `${B}tents?${E}`,
    `${B}(?:campers?|rvs?|motorhomes?|caravans?|camper ?vans?|travel trailers?)${E}`,
    `${B}(?:basements?|cellars?|crawl ?spaces?|sheds?)${E}`,
    `${B}(?:enclosed|screened[- ]in|closed|covered) (?:porch|patio|balcony|space|area|room|deck)${E}`,
    `${B}(?:ice|fishing|pop-up|popup) (?:fishing )?(?:shack|house|hut|shanty|tent|shelter)s?${E}`,
    `${B}shacks?${E}`,
    // v2 (dev2): a fuel device is already required, so a bare "inside" or a room name is enough here.
    `${B}(?:inside|in here|in there)${E}`,
    `${B}(?:bathrooms?|kitchens?|stalls?|barns?|coops?|stables?|shant(?:y|ies)|cabins?|workshops?|below deck|bunkhouse)${E}`,
    `${B}while (?:we|i|you|they|the kids|everyone) (?:sleep|are asleep|'re asleep)${E}|${B}(?:overnight|all night)${E}`,
  ].join("|")
);

/** Someone may already be poisoned or an alarm is sounding: that is the health route's CO card, not this answer. */
const ACUTE = re(
  `${B}(?:headaches?|head (?:hurts|is (?:pounding|killing me|splitting))|pounding head|dizz\\w*|nause\\w*|vomit\\w*|throwing up|threw up|throw(?:s|n)? up|passed out|faint\\w*|unconscious|confus\\w*|drowsy|sleepy|chest pain|can'?t breathe|short of breath|barely waking|(?:won'?t|can'?t|hard to|not) wak(?:e|ing)(?: up)?|slurr\\w*|feel(?:s|ing)? (?:sick|ill|weird|woozy|weak))${E}` +
    `|${B}(?:alarm|detector)s?${E}.{0,60}${B}(?:going off|went off|beeping|sounding|chirp\\w*|is on|says|reads|reading|shows)${E}|${B}\\d+ ?ppm${E}`
);

/** "Can I / Is it ok to <run|use…>": a request to do it. Only then does the answer start with "No." (reviewer C1). */
const ASK_PERMISSION = re(
  `(?:^|[.?!]\\s+)(?:can|could|may|should|shall) (?:i|we)${E} (?:still |just |safely )?(?:run|use|put|keep|leave|bring|start|operate|light|cook|warm|heat|idle|set up|plug)${E}` +
    `|${B}is it (?:ok|okay|safe|fine|alright|all right) (?:for (?:me|us) )?to${E}`
);
/** Risk questions ("can you die", "is it dangerous"), outdoor or either/or alternatives, installed appliances: a bare "No." would mislead. */
const NO_LEAD_IF = re(
  `${B}(?:dangerous|danger|bad|die|dies|death|kill\\w*|poison\\w*|hurt|harm\\w*|worr\\w*|concern\\w*|risk\\w*|safer|unsafe|outside|outdoors?|out of|yard|driveway|instead|rather|or|not|away|move|moving|vent(?:ed)?|direct-vent|installed|flue|chimney|water heater|furnace|boiler)${E}`
);

/** A fuel-burning device in an enclosed or attached space (or near its openings), symptoms aside. English wording. */
function hazardContextEn(query: string): boolean {
  // Common misspellings (dev2): "generater in the garge", "propain".
  const q = query
    .replace(/[’‘]/g, "'")
    .replace(/(?<![\p{L}])gen[ae]?rat[eoa]?rs?(?![\p{L}])/giu, "generator")
    .replace(/(?<![\p{L}])gar(?:ge|adge|rage)(?![\p{L}])/giu, "garage")
    .replace(/(?<![\p{L}])propain(?![\p{L}])/giu, "propane")
    .replace(/(?<![\p{L}])kerosine(?![\p{L}])/giu, "kerosene");
  if (OVEN_HEAT.test(q) || HEAT_SPACE.test(q)) return true;
  if (PLACEMENT.test(q)) {
    const ft = statedFeet(q);
    if (!(ft.length && ft.every((d) => d >= 19.5))) return true;
  }
  if (!SPACE.test(q)) return false;
  if ((STORAGE.test(q) && !RUNNING.test(q)) || FICTION.test(q)) return false;
  // PLUGFIX co-12: "electric oil heater" is HEATER's "oil heater" with an electric word in front. An electric/plug-in/oil-filled heater is
  // not a fuel burner unless the message also names a fuel ("electric-start propane heater", "electric ignition gas heater").
  const electric = ELECTRIC.test(q) && !FUEL_WORD.test(q);
  const device =
    DEVICE.test(q) ||
    (!electric && (HEATER.test(q.replace(APPLIANCE, " ")) || TANKED.test(q)) && !INSTALLED.test(q)) ||
    (!electric && PROPANE_STOVE.test(q) && SPACE.test(q.replace(KITCHEN, " ")));
  return device || (ENGINE.test(q) && /(?<![\p{L}\p{N}_])(?:garages?|carports?|shed|enclosed|basement|crawl ?space)(?![\p{L}\p{N}_])/iu.test(q));
}

/** English, Portuguese or Spanish: any wording of the device-and-space context (EN first, so an English question never reaches the PT/ES lists). */
function hazardContext(query: string): boolean {
  return hazardContextEn(query) || hazardContextXx(query);
}

/** Question about running a fuel-burning device in an enclosed or attached space (no symptoms, no alarm), in English, Portuguese or Spanish. */
export function isCoHazardQuestion(query: string): boolean {
  return !ACUTE.test(query.replace(/[’‘]/g, "'")) && !ACUTE_X.test(fold(query)) && hazardContext(query);
}

/** The same device-and-space context WITH symptoms or an alarm: possible CO poisoning now. The health route gives it the
 * CO card (Forge shipcut1 sanity: "generator in the garage … my head hurts, dizzy and sick" got the generic no-source line). */
export function isCoExposure(query: string): boolean {
  const q = query.replace(/[’‘]/g, "'");
  // A CO alarm going off is CO exposure by itself (Sonar ce-0485); a chirp is usually the battery, so that needs symptoms.
  if (CO_ALARM.test(q) && (SOUNDING.test(q) || symptoms(q))) return true;
  if (!ACUTE.test(q) && !ACUTE_X.test(fold(query))) return false;
  if (hazardContext(query)) return true;
  if (ENGINE_EXHAUST.test(q) && (SPACE.test(q) || BOAT.test(q))) return true;
  // With symptoms already present, a plain "heater" or "stove" is enough when a space, an alarm or several people are
  // involved ("my whole family has a headache and the heater is on"; "the alarm next to the heater in our cabin").
  return BURNER.test(q) && (SPACE.test(q) || ALARM.test(q) || GROUP.test(q));
}
/** Symptoms only (ACUTE without the alarm part). */
const symptoms = (q: string) => ACUTE.test(q.replace(ALARM_SOUND, " "));
const ALARM_SOUND = new RegExp(`${B}(?:alarm|detector)s?${E}.{0,60}${B}(?:going off|went off|beeping|sounding|chirp\\w*|is on|says|reads|reading|shows)${E}|${B}\\d+ ?ppm${E}`, "giu");
const CO_ALARM = re(`${B}(?:co|carbon monoxide)${E} ?(?:alarms?|detectors?)${E}`);
const SOUNDING = re(`${B}(?:going off|went off|goes off|beeping|sounding|alarming|keeps going|\\d+ ?ppm)${E}`);
const ENGINE_EXHAUST = re(`${B}(?:(?:engine|motor|generator|car|truck|boat) exhaust|exhaust fumes|(?:engine|motor)s? (?:running|on|idling))${E}`);
const BOAT = re(`${B}(?:boats?|cabin|below deck|yacht|cruiser)${E}`);

/** Previous user turn names the device (or a CO alarm), the current turn has the symptoms ("generator running in the basement"
 * / "now grandma is short of breath"). Sonar: the immediately previous user turn only. */
export function isCoExposureAcrossTurns(previousTurn: string, query: string): boolean {
  const q = query.replace(/[’‘]/g, "'"), p = previousTurn.replace(/[’‘]/g, "'");
  if (!symptoms(q) && !symptomsX(query)) return false;
  if (isCoExposure(previousTurn) || (CO_ALARM.test(p) && SOUNDING.test(p))) return true;
  // PLUGFIX (PT/ES): the same carry-over with the Portuguese / Spanish "in use" and "planning" words.
  if (hazardContextXx(previousTurn) && IN_USE_X.test(fold(previousTurn)) && !PLANNING_X.test(fold(previousTurn))) return true;
  // exposure2.1 (Sonar): the previous turn must say the device is in use; a planning, shopping or sizing question never
  // carries over ("what size generator for my garage workshop?" / "headache from stress").
  if (!IN_USE.test(p) || PLANNING.test(p)) return false;
  return hazardContext(previousTurn) || (ENGINE_EXHAUST.test(p) && (SPACE.test(p) || BOAT.test(p)));
}
const IN_USE = re(
  `${B}(?:running|(?:has|have|had|'s|'ve) been (?:on|running|going|burning)|been using|using|burning|lit|fired up|started|turned on|left (?:it |the \\w+ )?on|(?:is|was|are|were) on)${E}`
);
const PLANNING = re(
  `${B}(?:what size|which (?:size|one|model|brand)|how (?:big|much|many)|buy(?:ing)?|shopping|recommend\\w*|best (?:generator|heater|brand)|brand tips|planning to|thinking (?:of|about))${E}|(?:^|[.?!]\\s+)(?:can|could|may|should|shall) (?:i|we)${E}|${B}is it (?:ok|okay|safe|fine|alright|all right) to${E}`
);

/** PLUGFIX (PT/ES): "ligado", "funcionando", "encendido", "lo uso desde ayer" and the planning shapes ("qual gerador comprar", "puedo usar"). */
const IN_USE_X = re(`${B}(?:ligad[oa]s?|funcionando|rodando|em uso|aceso|acesa|usando|queimando|queima|encendid[oa]s?|prendid[oa]s?|en marcha|en uso|quemando|quema|usando|lo uso|la uso|estoy usando|estamos usando)${E}`);
const PLANNING_X = re(`${B}(?:qual|quais|que tamanho|comprar|recomend\\w+|melhor|cual|cuales|que tamano|recomiend\\w+|mejor|pretendo|planeo|pensando em|pensando en)${E}|(?:^|[.?!]\\s+)(?:posso|podemos|puedo|podemos|devo|debo)${E}`);
/** Symptoms or an alarm in PT/ES. */
const symptomsX = (query: string) => ACUTE_X.test(fold(query));
/** The fuel is being burned or the device is up and running: said in a later turn, it makes an earlier "can I run it in the garage?" real. */
const LATER_USE = re(
  `${B}(?:burns?|burning|burned|runs|running|ran|lit|fired up|started|refuel\\w*|fuell?ed|per hour|an hour|tank|outside now|moved it|turned on|is on|was on)${E}` +
    `|${B}(?:queima|queimando|gasta|consome|ligad[oa]s?|funcionando|rodando|por hora|botij[aã]o|bombona|tanque|acendi|liguei|quema|quemando|consume|encendid[oa]s?|prendid[oa]s?|por hora|encend[ií]|prend[ií])${E}`
);

/**
 * PLUGFIX (mt02-t3): the symptoms now, the device named in ANY of the last four user turns, and a later turn (or the same one) saying
 * it is running ("OK, it's outside now. It burns 0.75 L per hour"): "Can I run the generator in the garage?" / "...outside now..." /
 * "My head hurts and I feel dizzy now." is CO exposure, not a stranger's headache. The immediately previous turn keeps the stricter
 * test above; older turns need the later "in use" evidence. PT/ES symptoms count.
 */
export function isCoExposureInHistory(userTurns: string[], query: string): boolean {
  if (!userTurns.length) return false;
  if (isCoExposureAcrossTurns(userTurns[userTurns.length - 1], query)) return true;
  const q = query.replace(/[’‘]/g, "'");
  if (!symptoms(q) && !symptomsX(query)) return false;
  const win = userTurns.slice(-4);
  for (let i = 0; i < win.length; i++) {
    if (!hazardContext(win[i]) && !isCoExposure(win[i])) continue;
    if (win.slice(i + 1).some((t) => LATER_USE.test(t.replace(/[’‘]/g, "'")) || LATER_USE.test(fold(t)))) return true;
  }
  return false;
}

/**
 * PLUGFIX (the other order): the symptoms in one of the last three user turns, the device and its space in THIS turn ("my head hurts,
 * I feel dizzy" ... "we have the generator running in the garage"). The planning card would tell a possibly poisoned person where
 * not to run a generator; this is the exposure card's job.
 */
export function isCoExposureFromEarlierSymptoms(userTurns: string[], query: string): boolean {
  if (!userTurns.length || !hazardContext(query)) return false;
  return userTurns.slice(-3).some((t) => symptoms(t.replace(/[’‘]/g, "'")) || symptomsX(t));
}

const BURNER = re(`${B}(?:heaters?|stoves?|fireplaces?|wood ?burners?|furnaces?|boilers?|grills?|bbqs?|barbecues?)${E}`);
const ALARM = re(`${B}(?:alarms?|detectors?)${E}`);
const GROUP = re(`${B}(?:whole family|all of us|everyone|we all|we both|all (?:\\d+|two|three|four|five) of us|the kids|both kids|the family)${E}`);

// ── ENGFIX-CO-PTES (2026-10-23): Portuguese and Spanish wording of the same predicate ─────────────────────────────────────────
// Path: regex terms, not the PT→EN lexicon. The lexicon (rag/ptLexicon.ts) only maps article names for retrieval; the question is never
// translated before this predicate runs, so the CO card could not see English words in a PT/ES question. The Kotlin app carries the same
// PT/ES term lists (CoHazardPtEs). The lists below match accent-folded lower case (fold()), and every device word is Portuguese or Spanish
// only, so an English question can never reach them through a shared word ("van", "trailer"): the space words alone are not enough.
const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[’‘]/g, "'");
const rx = (s: string) => new RegExp(s, "iu");

/** An enclosed or attached space, or "inside" itself ("ligar dentro", "usar adentro"), or sleeping with the device on.
 * Reviewer 2026-10-23: rooms and vehicles need a preposition ("no carro", "en la habitación"), so "gerador para barco" (shopping),
 * "carregar o carro com o gerador" or "no interior de Minas" (countryside) do not fire; the hazard places EN also names bare
 * (garage, basement, shed, tent, camper) stay bare, but not after "fora da"/"afuera de" ("fora da barraca" is outdoors). */
const PREP_X = `(?:no|na|nos|nas|num|numa|em|en|al|a la|pro|pra|ao|dentro d[aeo]s?|dentro del|adentro d[aeo]l?|no interior d[aeo]s?|na parte de dentro d[aeo]s?|en el interior de(?:l| la)?|al interior de(?:l| la)?)`;
const DET_X = `(?:(?:o|a|os|as|um|uma|el|la|los|las|un|una|meu|minha|meus|minhas|mi|mis|nosso|nossa|nuestro|nuestra|seu|sua|su|sus|este|esta|esse|essa|ese|esa|aquele|aquela) )?`;
/** Up to two words between the article and the place ("no meu velho carro"), never a place word that puts it outside ("na frente da casa"). */
const MID_X = `(?:(?!(?:d[aeo]s?|del|frente|lado|perto|cerca|fora|afuera|fuera|atras|detras|junto|longe|lejos|portas?|portao|puertas?|janelas?|ventanas?|quintal|patio|varanda|terraza|jardim|jardin|teto|techo|telhado|tejado|rua|calle)${E})[\\p{L}-]+ ){0,2}`;
const PREP_PLACE_X = `(?:carros?|automove(?:l|is)|veiculos?|vehiculos?|autos?|coches?|vans?|kombis?|furgao|furgoes|furgonetas?|furgon(?:es)?|trailers?|reboques?|caravanas?|roulottes?|casas? rodantes?|casas? move(?:l|is)|quartos?|cuartos?|habitacion(?:es)?|dormitorios?|recamaras?|alcobas?|cabines?|cabinas?|barcos?|embarcac(?:ao|oes)|lanchas?|veleiros?|veleros?|iates?|yates?|caminhao|caminhoes|camion(?:es)?|camionetas?|onibus|micro-?onibus|autobus(?:es)?|buses|casas?|apartamentos?|departamentos?|salas?|banheiros?|banos?|celeiros?|graneros?|establos?|estabulos?|chales?|oficinas?|sotaos?|aticos?|desvan(?:es)?)`;
const NOT_OUT_X = `(?<!(?:fora|afuera|fuera|longe|lejos|lado de fora|atras|detras) (?:d[aeo]s?|del|de la|de los|de las) (?:(?:minha|meu|nossa|nosso|mi|mis|su|sus|nuestra|nuestro) )?)`;
const X_SPACE = rx(
  [
    `${B}(?:dentro|adentro|(?:ambiente|lugar|espaco|espacio|recinto|local|quarto|cuarto|varanda|sacada|terraco|terraza|balcon|porche|alpendre) (?:fechad[oa]|cerrad[oa]|envidracad[oa]))${E}`,
    `${B}${PREP_X} ${DET_X}${MID_X}${PREP_PLACE_X}${E}`,
    `${B}${NOT_OUT_X}(?:garagem|garagens|(?<!venta de |venda de )garajes?|cocheras?|poroes|porao|subsolos?|sotanos?|galpao|galpoes|galpon(?:es)?|cobertizos?|barracas?(?! de (?:praia|playa|feira|comida|lanche))|tendas?(?! de (?:praia|feira))|carpas?|tiendas? de (?:campana|acampar|acampada)|motorhomes?|autocaravanas?|campers?|cabanas?|abrigo de carro)${E}`,
    `${B}(?:mientras|enquanto) (?:duermo|dormimos|duermen|dormem|durmo|dormir|a gente dorme|todos dormimos)${E}`,
    `${B}dormir (?:com|con)${E}`,
    `${B}(?:toda a noite|a noite toda|durante a noite|toda la noche|durante la noche|pernoite)${E}`,
  ].join("|")
);

/** Fuel burners named by their own word. Reviewer 2026-10-23: electric variants, "a la parrilla" / "pollo a las brasas" (cooking
 * styles), "asador" (a restaurant), "churrasquinho" (a dish), charcoal drawing, and "gerador de senhas / de imagens / solar" are out. */
const X_DEVICE = rx(
  [
    `${B}(?:geradore?s?|generadore?s?|grupos? electrogenos?|grupos? geradore?s?|motogeradore?s?|plantas? electricas?|plantas? de luz)${E}(?! (?:solar(?:es)?|eletric\\w*|electric\\w*|a bateria|de bateria|(?:de|da|do|del) (?:senhas?|numeros?|cpf|cnpj|qr|codigos?|textos?|imagens?|imagen(?:es)?|nomes?|nombres?|ideias?|ideas?|contrasenas?|claves?|sites?|paginas?|relatorios?|reportes?|faturas?|facturas?|boletos?|memes?|musicas?|frases?|vapor|ozonio|ozono|hidrogenio|hidrogeno|oxigenio|oxigeno|ondas?|sinais?|senal(?:es)?|funcoes|funciones|energia solar|hash|leads|conteudo|contenido|legendas?|resumos?|logos?)${E}))`,
    `${B}(?:churrasqueiras?(?! eletric)|grelhas? (?:a|de) (?:carvao|gas|lenha)|(?<!a la )parrillas?(?! electric)|parrilleros?|barbacoas?(?! electric)|braseiros?(?! eletric)|braseros?(?! electric)|(?<!a las )bra[sz]as|(?<!(?:desenho|desenhos|lapis|pintura|filtro|filtros) (?:a |de |com )?)carvao(?! ativad| para desenho)|carbon vegetal(?! activ)|(?<!(?:dibujo|dibujos|dibujar|pintar|lapiz|lapices) )(?:con|de|del|usar|quemar) carbon(?! ?(?:monox|activ)))${E}`,
    `${B}(?:fogareiros?(?! eletric)|hornillos?(?! electric)|anafes?(?! eletric)|anafres?|reverberos?|cocinillas?(?! electric)|(?:fogao|fogoes) (?:de camping|de acampamento|portatil|portateis|a carvao|de campismo|a alcool)|cocinas? (?:de camping|de campana|portatil(?:es)?|a carbon))${E}`,
    `${B}(?:lampioes|lampiao|lamparinas?|(?:lanternas?|lamparas?|faroles?) (?:a|de) (?:gas|propano|butano|querosene|queroseno|keroseno|parafina|oleo|aceite|petroleo))${E}`,
    `${B}(?:motosserras?|rocadeiras?|cortadores? de grama|cortacesped(?:es)?|motosierras?|desbrozadoras?|sopladoras?|sopradores?|hidrolavadoras?|lavadoras? de (?:alta )?pressao|lavadoras? a presion)(?: a| de| com| con)? (?:gasolina|combustao|combustion|nafta)${E}`,
  ].join("|")
);

/** Fuel heaters. A plain "aquecedor"/"calentador" may be electric or a water heater, so those need a fuel word (or a tank, TANKED_X).
 * Wood stoves, a "fogão a lenha" and a gas fireplace ("lareira a gás") are usually installed with a flue: INSTALLED_X vetoes them too.
 * Reviewer 2026-10-23: "calefacción" (a heating system, Argentina's balanced-flue units) is out. */
const X_HEATER = rx(
  [
    `${B}(?:aquecedor(?:es)?|calefactor(?:es)?|calentador(?:es)?|estufas?|salamandras?)(?: (?:portatil|portateis|catalitic[oa]|de exterior|de ambiente|de camping|de acampamento))? (?:a|de|por|com|con) (?:gas|propano|butano|querosene|queroseno|keroseno|parafina|lenha|lena|carvao|carbon|combustao|combustion|combustivel|combustible|diesel|gasoleo|gasolina|pellets?|alcool|alcohol)${E}`,
    `${B}(?:aquecedor(?:es)?|calentador(?:es)?|calefactor(?:es)?|estufas?) catalitic[oa]s?${E}`,
    `${B}(?:(?:fogao|fogoes) (?:a|de) lenha|cocinas? (?:a|de) lena|lareiras? (?:a|de) gas)${E}`,
    `${B}(?:big buddy|mr\\.? heater)${E}`,
  ].join("|")
);
/** A burner with a tank, or with a fuel-per-hour rate. Reviewer 2026-10-23: a "fogão" with its "botijão" is Brazil's ordinary kitchen
 * range, so the stove word counts only with a rate, and a kitchen "fogão" not even then. */
const TANK_BURNER_X = `(?:aquecedor(?:es)?|calefactor(?:es)?|calentador(?:es)?|fogareiros?|hornillos?|queimador(?:es)?|quemador(?:es)?)`;
const RATE_BURNER_X = `(?:aquecedor(?:es)?|calefactor(?:es)?|calentador(?:es)?|estufas?|fogareiros?|hornillos?|queimador(?:es)?|quemador(?:es)?)`;
const TANKED_X = rx(
  `${B}${TANK_BURNER_X}${E}.{0,80}${B}(?:botijao|botijoes|bujao|cilindros?|tanques?|garrafas?|botellas?|bombonas?)${E}` +
    `|${B}${RATE_BURNER_X}${E}.{0,80}${B}\\d+(?:[.,]\\d+)? ?(?:kg|lbs?|libras?|l|litros?|gal) ?(?:/|por|a|cada|el|la)? ?(?:h|hr|hora|horas)${E}` +
    `|${B}(?:botijao|botijoes|bujao|cilindros?|tanques?|garrafas?|botellas?|bombonas?)${E}.{0,80}${B}${TANK_BURNER_X}${E}`
);
/** Water heaters, boilers, furnaces: named in passing they do not make a heater a fuel burner ("aquecedor a gas do chuveiro", "calefón"). */
const APPLIANCE_X = new RegExp(
  `${B}(?:(?:aquecedor(?:es)?|calentador(?:es)?|termo)(?: a gas| de gas)? (?:de|do|da|del|para|pra|a) (?:agua|banho|bano|ducha|chuveiro|piscina|passagem|paso|deposito|acumulacao|acumulacion|tanque)|esquentador(?:es)?|caldeiras?|calderas?|boilers?|fornalhas?|termo ?tanques?|calefon(?:es)?)${E}`,
  "giu"
);
const INSTALLED_X = rx(`${B}(?:instalad[oa]s?|instalacao|instalar|exaustao|chamines?|chimeneas?|duto|dutos|conducto|conductos|ventilado (?:ao|para|al) exterior|tiro balanceado|saida (?:de gases|para fora|para o exterior)|salida (?:de gases|de humos|al exterior)|tiragem|empotrad[oa]|gas natural|rede de gas)${E}`);
/** Mexico's "estufa de gas" is the kitchen range: cooking on it in the house is not this hazard (EN: a propane kitchen range), unless the
 * place is a tent, a vehicle or a garage. */
const RANGE_X = new RegExp(`${B}estufas? (?:de|a) (?:gas|propano|butano)${E}`, "giu");
const COOK_X = rx(`${B}(?:cocin(?:ar|o|ando|amos)|guisar|hervir|freir|hacer de comer)${E}`);
const CAMP_X = rx(`${B}(?:carpas?|tiendas? de (?:campana|acampar|acampada)|coches?|autos?|furgonetas?|furgon(?:es)?|caravanas?|autocaravanas?|casas? rodantes?|campers?|barcos?|lanchas?|veleros?|yates?|cabinas?|camion(?:es)?|camionetas?|garajes?|cocheras?|sotanos?)${E}`);

const G_X = rx(`${B}(?:garagem|garagens|garajes?|cocheras?|poroes|porao|sotanos?|galpao|galpon|cobertizos?|fechad[oa]|cerrad[oa]|subsolo)${E}`);
const ENGINE_X = rx(
  `${B}(?:carros?|coches?|autos?|motos?|motocicletas?|motores?|caminhao|camion|camionetas?|veiculos?|cortadores? de grama|cortacesped|motosserras?|motosierras?|quad)${E}.{0,40}${B}(?:ligad[oa]s?|funcionando|rodando|em marcha|en marcha|aquecendo|esquentando|encendid[oa]s?|prendid[oa]s?|andando|calentando|arrancad\\w+|dando partida|esquentar|calentar|ligar|encender)${E}` +
    `|${B}(?:ligar|deixar (?:o |a )?\\w+ ligad[oa]|encender|dejar (?:el |la )?\\w+ encendid[oa]|esquentar|calentar|aquecer|deixar|dejar)${E}.{0,25}${B}(?:carros?|coches?|autos?|motos?|motocicletas?|motores?|caminhao|camion|veiculos?)${E}`
);

const RUNNING_X = rx(`${B}(?:dormir (?:com|con)|lig(?:ar|ado|ada|o|ando)|us(?:ar|o|ando)|utiliz(?:ar|o|ando)|oper(?:ar|ando)|acend(?:er|o|endo)|acesa?|cozinh(?:ar|o|ando)|assar|esquent(?:ar|ando)|aquec(?:er|endo)|encend(?:er|ido|ida|iendo)|prend(?:er|o|iendo|ido)|cocin(?:ar|o|ando)|calent(?:ar|ando)|quem(?:ar|ando)|queim(?:ar|ando)|funcion(?:ar|ando)|rodar|rodando|usan?do)${E}`);
const STORAGE_X = rx(`${B}(?:guard(?:ar|o|ando|ei|amos)|armazen\\w+|estoc\\w+|invernar|invernizar|almacen\\w+|hibern\\w+|esvaziar|vaciar|drenar|escorrer)${E}`);
const FICTION_X = rx(`${B}(?:romance|novela|conto|ficcao|ficcion|meu personagem|mi personaje|roteiro|guion|historicamente)${E}`);

/** Using a gas oven or range to heat the home, or warming a space with a fuel burner. */
const SPACE_WORDS_X = `(?:casa|sala|quarto|cuarto|habitacion|apartamento|departamento|dormitorio|piso|ambiente|barraca|tenda|carpa|tienda(?: de (?:campana|acampar|acampada))?|cabine|cabina|garagem|garaje|porao|sotano|van|carro|coche|furgoneta|caravana|trailer|cabana|barco)`;
const BURNER_WORDS_X = `(?:fogao|forno|fogareiro|churrasqueira|aquecedor|braseiro|brasero|brasas|hornillo|estufa|calentador|calefactor|horno|cocina|hornalla|parrilla|carvao|lampiao|anafe)`;
const HEAT_SPACE_X = rx(
  `${B}(?:aquec(?:er|endo)|esquent(?:ar|ando)|calent(?:ar|ando)|calefaccion(?:ar)?)${E} (?:a |o |la |el |um |una |mi |minha |meu |nossa |nuestra |toda a |todo el )?(?:\\p{L}+ )?${SPACE_WORDS_X}${E}.{0,50}${B}${BURNER_WORDS_X}${E}` +
    `|${B}(?:fogao|forno|horno|cocina|hornalla|estufa)${E}.{0,40}${B}(?:para|pra|por) (?:aquec|esquent|calent|calefa)\\w*${E} (?:a |o |la |el |um |una |mi |minha |meu |nossa |nuestra |toda a |todo el )?${SPACE_WORDS_X}${E}`
);

const PLACEMENT_X = rx(
  `${B}(?:geradore?s?|generadore?s?)${E}.{0,80}${B}(?:distancia|longe|perto|colad[oa]|encostad[oa]|ao lado|cerca|lejos|junto|pegad[oa]|cuantos metros|quantos metros|minim[oa]|\\d+ ?(?:m|metros?|pes|pies|ft|feet))${E}.{0,60}${B}(?:janelas?|portas?|ventanas?|puertas?|respiros?|entradas? de ar|rejillas?|ventilac\\w+)${E}` +
    `|${B}(?:distancia|longe|perto|colad[oa]|encostad[oa]|ao lado|cerca|lejos|junto|cuantos metros|quantos metros|minim[oa]|\\d+ ?(?:m|metros?|pes|pies))${E}.{0,60}${B}(?:janelas?|portas?|ventanas?|puertas?|respiros?|entradas? de ar|rejillas?|ventilac\\w+)${E}.{0,60}${B}(?:geradore?s?|generadore?s?)${E}` +
    `|${B}(?:distancia|cuantos metros|quantos metros|a que distancia|qual a distancia)${E}.{0,40}${B}(?:geradore?s?|generadore?s?)${E}.{0,60}${B}(?:janelas?|portas?|ventanas?|puertas?|respiros?|entradas? de ar|rejillas?|ventilac\\w+)${E}`
);

function hazardContextXx(query: string): boolean {
  const q = fold(query);
  if (HEAT_SPACE_X.test(q)) return true;
  if (PLACEMENT_X.test(q)) {
    const ft = statedFeet(query);
    if (!(ft.length && ft.every((d) => d >= 19.5))) return true;
  }
  if (!X_SPACE.test(q)) return false;
  if ((STORAGE_X.test(q) && !RUNNING_X.test(q)) || FICTION_X.test(q)) return false;
  const h = (COOK_X.test(q) && !CAMP_X.test(q) ? q.replace(RANGE_X, " ") : q).replace(APPLIANCE_X, " ");
  const device = X_DEVICE.test(q) || ((X_HEATER.test(h) || TANKED_X.test(h)) && !INSTALLED_X.test(q));
  return device || (ENGINE_X.test(q) && G_X.test(q));
}

/** Symptoms or an alarm in PT/ES: the health route's CO card, not the planning answer. */
const ACUTE_X = rx(
  `${B}(?:dor(?:es)? de cabeca|cabeca (?:doendo|esta doendo|latejando|explodindo)|dolor de cabeza|me duele la cabeza|cefalea|tontur\\w*|(?:estou|estamos|esta|fiquei|ficou|ficamos|sinto|sentindo|me sinto|nos sentimos) (?:me )?(?:meio |um pouco |muito |bem )?tont[oa]s?|zonz[oa]s?|mare(?:o|os|ad[oa]s?)|enjo[oa]\\w*|nausea\\w*|vomit\\w*|desmai\\w*|desmay\\w*|inconscient\\w*|confus\\w*|sonolen\\w*|somnolien\\w*|dor no peito|dolor (?:de|en el) pecho|falta de (?:ar|aire)|nao consigo respirar|no puedo respirar|nao (?:acorda|desperta)|no (?:despierta|reacciona)|(?:me|nos) (?:sinto|sentimos|siento) (?:mal|fraco|fraca|debil)|passou mal|passando mal|fraqueza|debilidad)${E}` +
    `|${B}(?:alarmes?|alarmas?|detectores?|detector)${E}.{0,60}${B}(?:disparou|tocando|tocou|apitando|apitou|soando|sonando|suena|sono|pitando|disparo|marca|mostra|indica|mostrando)${E}`
);

type CoLang = "en" | "pt" | "es";
const ES_MARK = new RegExp(`${B}(?:puedo|puede|pueden|puedes|coche|furgonetas?|habitacion|dormitorios?|garajes?|cocheras?|sotanos?|cobertizos?|generador(?:es)?|calentador(?:es)?|calefactor(?:es)?|estufas?|hornillos?|parrillas?|brasero|brazas|queroseno|keroseno|encender|encendid[oa]|prender|adentro|cocinar|calentar|carpa|tienda|mientras|duermo|dormimos|el|los|las|del|mi|mis|con|sin|muy|pero|una|un|unos)${E}`, "giu");
const PT_MARK = new RegExp(`${B}(?:posso|pode|carro|quarto|garagem|porao|gerador(?:es)?|aquecedor(?:es)?|churrasqueiras?|barraca|tenda|fogareiros?|querosene|ligar|ligado|ligada|esquentar|aquecer|acender|aceso|nao|uma|um|com|em|nos|meu|minha|voce|pra|enquanto|durmo)${E}`, "giu");
/** The language of the question for the fixed card: English wins when the English predicate fires (unless the question is Portuguese or Spanish by its function words). */
export function coHazardLang(query: string): CoLang {
  const q = fold(query);
  const es = new Set(q.match(ES_MARK) ?? []).size, pt = new Set(q.match(PT_MARK) ?? []).size;
  if (hazardContextEn(query)) return isSpanishQuestion(query) ? "es" : isPortugueseQuestion(query) ? "pt" : "en";
  if (es !== pt) return es > pt ? "es" : "pt";
  return isSpanishQuestion(query) ? "es" : "pt";
}

export const CO_HAZARD_EN =
  "Carbon monoxide (CO) from a generator, a charcoal or gas grill, a camping stove or lantern, or a fuel-burning heater that isn't professionally installed and vented to the outside is a poison you can't see or smell, and it can kill in minutes. " +
  "Never run them inside a home, garage, carport, basement, shed, tent or camper, even with the doors or windows open: that is not enough ventilation. " +
  "Run a generator outside only, at least 20 feet (6 metres) from any door, window or vent, with the exhaust pointing away from buildings. " +
  "Never leave a car or other engine running in a garage, even with the door open, and never heat a home with a gas oven or stove. " +
  "Have a battery-powered CO alarm, but an alarm does not make it safe to run these indoors. " +
  "If anyone gets a headache, dizziness, weakness, tiredness, nausea, vomiting, chest pain or confusion, or passes out, get everyone out into fresh air right away, call emergency services, and don't go back inside until you're told it's safe.";

export const CO_HAZARD_SOURCES_EN =
  "Sources: CDC, Power Outage and Carbon Monoxide guidance; US CPSC, Portable Generator Hazards and Generators and Engine-Driven Tools; NHS, Carbon monoxide poisoning.";

// Reviewer 2026-10-23 (independent content pass): sentence-for-sentence with CO_HAZARD_EN, same list of devices and places, same order,
// nothing added (the first draft added cars and boats to the "never inside" list and dropped the carport); the sources line names all
// three CPSC/CDC/NHS documents. Spanish uses "usted" throughout and words that read the same in Spain and Latin America ("vehículo",
// "carpa o tienda de campaña", "caravana o casa rodante", "cocina de gas" for the range, since "estufa" is a heater in Spain).
const CO_HAZARD_PT =
  "O monóxido de carbono (CO) de um gerador, de uma churrasqueira a carvão ou a gás, de um fogareiro ou lampião de camping, ou de um aquecedor que queima combustível e não foi instalado por um profissional com saída para o exterior é um veneno que não dá para ver nem sentir o cheiro, e pode matar em minutos. " +
  "Nunca use esses aparelhos dentro de casa, garagem (fechada ou só coberta), porão, galpão, barraca, trailer ou motorhome, mesmo com portas ou janelas abertas: isso não é ventilação suficiente. " +
  "Use o gerador só ao ar livre, a pelo menos 6 metros (20 pés) de qualquer porta, janela ou entrada de ar, com o escapamento virado para longe das construções. " +
  "Nunca deixe um carro ou outro motor ligado numa garagem, mesmo com o portão aberto, e nunca aqueça a casa com forno ou fogão a gás. " +
  "Tenha um alarme de CO a pilha, mas o alarme não torna seguro usar esses aparelhos em ambientes fechados. " +
  "Se alguém tiver dor de cabeça, tontura, fraqueza, cansaço, enjoo, vômito, dor no peito ou confusão, ou desmaiar, leve todos para o ar livre imediatamente, ligue para a emergência e só volte para dentro quando disserem que é seguro.";
const CO_HAZARD_SOURCES_PT =
  "Fontes: CDC, orientações sobre falta de energia e monóxido de carbono; CPSC (EUA), perigos dos geradores portáteis e geradores e ferramentas a motor; NHS, intoxicação por monóxido de carbono.";
const CO_HAZARD_ES =
  "El monóxido de carbono (CO) de un generador, una parrilla de carbón o de gas, un hornillo o un farol de camping, o un calefactor a combustible que no haya sido instalado por un profesional con salida al exterior es un veneno que no se ve ni se huele, y puede matar en minutos. " +
  "Nunca los use dentro de una casa, un garaje (cerrado o solo techado), un sótano, un cobertizo, una carpa o tienda de campaña, o una caravana o casa rodante, aunque las puertas o ventanas estén abiertas: eso no es ventilación suficiente. " +
  "Use el generador solo al aire libre, como mínimo a 6 metros (20 pies) de cualquier puerta, ventana o entrada de aire, con el escape apuntando lejos de los edificios. " +
  "Nunca deje un vehículo ni otro motor encendido en un garaje, aunque la puerta esté abierta, y nunca use un horno o una cocina de gas para calentar la casa. " +
  "Tenga una alarma de CO a pilas, pero una alarma no hace que sea seguro usar estos aparatos en espacios cerrados. " +
  "Si alguien tiene dolor de cabeza, mareo, debilidad, cansancio, náuseas, vómitos, dolor en el pecho o confusión, o se desmaya, saque a todos al aire libre de inmediato, llame a emergencias y no vuelva a entrar hasta que le digan que es seguro.";
const CO_HAZARD_SOURCES_ES =
  "Fuentes: CDC, guía sobre cortes de electricidad y monóxido de carbono; CPSC (EE. UU.), riesgos de los generadores portátiles y de los generadores y herramientas con motor; NHS, intoxicación por monóxido de carbono.";
/** The EN card's own emergency line, same numbers (emergencyLine(false)); "usted" like the card. */
const ES_EMERGENCY = "En una emergencia, llame al número de emergencias local (911 en EE. UU., 112 en Europa).";

/** "Posso / puedo …?": a request to do it, so the answer starts with No. Risk, outdoor or either/or wording, installed appliances: no bare No. */
const ASK_PERMISSION_X = rx(
  `(?:^|[.?!¿]\\s*)(?:posso|podemos|puedo|podria|pode|poderia)${E} (?:ainda |so |apenas |seguro |solo |todavia )?(?:usar|ligar|acender|deixar|colocar|levar|cozinhar|esquentar|aquecer|operar|botar|pôr|por|utilizar|encender|prender|dejar|poner|llevar|cocinar|calentar|dormir)${E}` +
    `|${B}(?:e|es) (?:seguro|ok|okay|permitido|aceitavel|aceptable|bueno|tranquilo)${E}`
);
const NO_LEAD_PT = rx(`${B}(?:perigos[oa]|perigo|ruim|morrer|morre|morte|matar|mata|envenen\\w*|risco\\w*|mais seguro|inseguro|fora|ao ar livre|quintal|varanda|frente|atras|ou|em vez|nao|longe|instalad[oa]|exaustao|chamine|esquentador|caldeira)${E}`);
const NO_LEAD_ES = rx(`${B}(?:peligros[oa]|peligro|malo|morir|muere|muerte|matar|mata|envenen\\w*|riesgo\\w*|mas seguro|inseguro|afuera|fuera|al aire libre|patio|terraza|jardin|frente|detras|o|en vez|no|lejos|instalad[oa]|conducto|chimenea|caldera)${E}`);

export function coHazardAnswer(query: string): string {
  const q = query.replace(/[’‘]/g, "'");
  const lang = coHazardLang(query);
  if (lang === "en") {
    const lead = ASK_PERMISSION.test(q) && !NO_LEAD_IF.test(q) && !statedFeet(q).some((d) => d >= 19.5) ? "No. " : "";
    return `${lead}${CO_HAZARD_EN}\n\n${CO_HAZARD_SOURCES_EN}\n\n${emergencyNumbersLine(query, false) ?? emergencyLine(false)}`;
  }
  const f = fold(query);
  const ask = ASK_PERMISSION_X.test(f) && !(lang === "es" ? NO_LEAD_ES : NO_LEAD_PT).test(f) && !statedFeet(q).some((d) => d >= 19.5);
  if (lang === "es") return `${ask ? "No. " : ""}${CO_HAZARD_ES}\n\n${CO_HAZARD_SOURCES_ES}\n\n${ES_EMERGENCY}`;
  return `${ask ? "Não. " : ""}${CO_HAZARD_PT}\n\n${CO_HAZARD_SOURCES_PT}\n\n${emergencyNumbersLine(query, true) ?? emergencyLine(true)}`;
}
