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
  const device =
    DEVICE.test(q) ||
    ((HEATER.test(q.replace(APPLIANCE, " ")) || TANKED.test(q)) && !INSTALLED.test(q)) ||
    (PROPANE_STOVE.test(q) && SPACE.test(q.replace(KITCHEN, " ")));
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
  if (!symptoms(q)) return false;
  if (isCoExposure(previousTurn) || (CO_ALARM.test(p) && SOUNDING.test(p))) return true;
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

/** An enclosed or attached space, or "inside" itself ("ligar dentro", "usar adentro"), or sleeping with the device on. */
const X_SPACE = rx(
  [
    `${B}(?:dentro|adentro|(?:no|en el|al) interior|ambiente (?:fechad[oa]|cerrad[oa])|(?:lugar|espaco|espacio|recinto|local) (?:fechad[oa]|cerrad[oa]))${E}`,
    `${B}(?:carros?|automovel|veiculos?|autos?|coches?|vans?|kombis?|furgao|furgonetas?|furgones|furgon|trailers?|reboque|motorhomes?|autocaravanas?|caravanas?|roulottes?|casa rodante|casa movel|barracas?|tendas?|carpas?|tiendas? de (?:campana|acampar|acampada)|quartos?|cuartos?|habitacion(?:es)?|dormitorios?|recamaras?|alcobas?|garagem|garagens|garajes?|cocheras?|poroes|porao|sotanos?|cabines?|cabinas?|barcos?|embarcacao|lanchas?|veleiros?|veleros?|botes?|iates?|yates?|caminhao|caminhoes|camion(?:es)?|camionetas?|cabanas?|galpao|galpon|cobertizos?|abrigo de carro)${E}`,
    `${B}(?:mientras|enquanto) (?:duermo|dormimos|duermen|dormem|durmo|dormir|dormimos|a gente dorme|todos dormimos)${E}`,
    `${B}dormir (?:com|con)${E}`,
    `${B}(?:toda a noite|a noite toda|durante a noite|toda la noche|durante la noche|de noche|pernoite)${E}`,
  ].join("|")
);

const X_DEVICE = rx(
  [
    `${B}(?:geradore?s?|generadore?s?|grupos? electrogenos?|grupos? geradore?s?|motogeradore?s?|plantas? electricas?|plantas? de luz)${E}`,
    `${B}(?:churrasqueiras?(?! eletric)|churrasquinho|grelhas? (?:a|de) (?:carvao|gas|lenha)|parrillas?(?! electric)|parrilleros?|asadores?|barbacoas?|braseiros?|brasero|brasas|brazas|carvao(?! ativad)|carbon vegetal|(?:con|de|del|usar|quemar) carbon(?! ?(?:monox|activ)))${E}`,
    `${B}(?:fogareiros?|hornillos?|anafes?|anafres?|reverberos?|cocinillas?|(?:fogao|fogoes) (?:de camping|de acampamento|portatil|portateis|a lenha|a carvao|de campismo|a alcool)|cocinas? (?:de camping|de campana|portatil|a lena|a carbon))${E}`,
    `${B}(?:estufas?|salamandras?) (?:de|a) (?:gas|propano|butano|lena|lenha|carbon|carvao|queroseno|keroseno|querosene|parafina|pellets?|combustion|combustao|combustible|combustivel|gasolina|alcohol|alcool)${E}`,
    `${B}(?:lampioes|lampiao|lamparinas?|(?:lanternas?|lamparas?|faroles?) (?:a|de) (?:gas|propano|butano|querosene|queroseno|keroseno|parafina|oleo|aceite|petroleo))${E}`,
    `${B}(?:motosserras?|rocadeiras?|cortadores? de grama|cortacesped(?:es)?|motosierras?|desbrozadoras?|sopladoras?|sopradores?)(?: a| de| com| con)? (?:gasolina|combustao|combustion|nafta)${E}`,
  ].join("|")
);

/** Fuel heaters. A plain "aquecedor"/"calentador" may be electric or a water heater, so those need a fuel word (or a tank, TANKED_X). */
const X_HEATER = rx(
  [
    `${B}(?:aquecedor(?:es)?|calefactor(?:es)?|calentador(?:es)?|estufas?|calefaccion|salamandras?)(?: (?:portatil|portateis|catalitic[oa]|de exterior|de ambiente|de camping|de acampamento))? (?:a|de|por|com|con) (?:gas|propano|butano|querosene|queroseno|keroseno|parafina|lenha|lena|carvao|carbon|combustao|combustion|combustivel|combustible|diesel|gasoleo|gasolina|pellets?|alcool|alcohol)${E}`,
    `${B}(?:aquecedor(?:es)?|calentador(?:es)?|calefactor(?:es)?) catalitic[oa]s?${E}`,
    `${B}(?:big buddy|mr\\.? heater)${E}`,
  ].join("|")
);
const TANKED_X = rx(
  `${B}(?:aquecedor(?:es)?|calefactor(?:es)?|calentador(?:es)?|estufas?|fogareiros?|fogao|fogoes|hornillos?|queimador(?:es)?|quemador(?:es)?)${E}.{0,80}${B}(?:botijao|botijoes|bujao|cilindros?|tanques?|garrafas?|botellas?|bombonas?|\\d+(?:[.,]\\d+)? ?(?:kg|lbs?|libras?|l|litros?|gal) ?(?:/|por|a|cada|el|la)? ?(?:h|hr|hora|horas))${E}` +
    `|${B}(?:botijao|botijoes|bujao|cilindros?|tanques?|garrafas?|botellas?|bombonas?)${E}.{0,80}${B}(?:aquecedor(?:es)?|calefactor(?:es)?|calentador(?:es)?|estufas?|fogareiros?|fogao|fogoes|hornillos?|queimador(?:es)?|quemador(?:es)?)${E}`
);
/** Water heaters, boilers, furnaces: named in passing they do not make a heater a fuel burner ("aquecedor a gas do chuveiro"). */
const APPLIANCE_X = new RegExp(
  `${B}(?:(?:aquecedor(?:es)?|calentador(?:es)?|termo)(?: a gas| de gas)? (?:de|do|da|del|para|pra) (?:agua|banho|bano|ducha|chuveiro|piscina|passagem|acumulacao)|esquentador(?:es)?|caldeiras?|calderas?|boilers?|fornalhas?|termo ?tanques?)${E}`,
  "giu"
);
const INSTALLED_X = rx(`${B}(?:instalad[oa]s?|instalacao|exaustao|chamine|duto|dutos|conducto|conductos|ventilado (?:ao|para|al) exterior|tiragem|empotrad[oa]|gas natural|rede de gas)${E}`);

const G_X = rx(`${B}(?:garagem|garagens|garajes?|cocheras?|poroes|porao|sotanos?|galpao|galpon|cobertizos?|fechad[oa]|cerrad[oa]|subsolo)${E}`);
const ENGINE_X = rx(
  `${B}(?:carros?|coches?|autos?|motos?|motocicletas?|motores?|caminhao|camion|camionetas?|veiculos?|cortadores? de grama|cortacesped|motosserras?|motosierras?|quad)${E}.{0,40}${B}(?:ligad[oa]s?|funcionando|rodando|em marcha|en marcha|aquecendo|esquentando|encendid[oa]s?|prendid[oa]s?|andando|calentando|arrancad\\w+|dando partida|esquentar|calentar|ligar|encender)${E}` +
    `|${B}(?:ligar|deixar (?:o |a )?\\w+ ligad[oa]|encender|dejar (?:el |la )?\\w+ encendid[oa]|esquentar|calentar|aquecer|deixar|dejar)${E}.{0,25}${B}(?:carros?|coches?|autos?|motos?|motocicletas?|motores?|caminhao|camion|veiculos?)${E}`
);

const RUNNING_X = rx(`${B}(?:dormir (?:com|con)|lig(?:ar|ado|ada|o|ando)|us(?:ar|o|ando)|utiliz(?:ar|o|ando)|oper(?:ar|ando)|acend(?:er|o|endo)|acesa?|cozinh(?:ar|o|ando)|assar|esquent(?:ar|ando)|aquec(?:er|endo)|encend(?:er|ido|ida|iendo)|prend(?:er|o|iendo|ido)|cocin(?:ar|o|ando)|calent(?:ar|ando)|quem(?:ar|ando)|queim(?:ar|ando)|funcion(?:ar|ando)|rodar|rodando|usan?do)${E}`);
const STORAGE_X = rx(`${B}(?:guard(?:ar|o|ando|ei|amos)|armazen\\w+|estoc\\w+|invernar|invernizar|almacen\\w+|hibern\\w+|esvaziar|vaciar|drenar|escorrer)${E}`);
const FICTION_X = rx(`${B}(?:romance|novela|conto|ficcao|ficcion|meu personagem|mi personaje|roteiro|guion|historicamente)${E}`);

/** Using a gas oven or range to heat the home, or warming a space with a fuel burner. */
const SPACE_WORDS_X = `(?:casa|sala|quarto|cuarto|habitacion|apartamento|piso|ambiente|barraca|tenda|carpa|tienda(?: de (?:campana|acampar|acampada))?|cabine|cabina|garagem|garaje|porao|sotano|van|carro|coche|furgoneta|caravana|trailer|cabana|barco)`;
const BURNER_WORDS_X = `(?:fogao|forno|fogareiro|churrasqueira|aquecedor|braseiro|brasero|brasas|hornillo|estufa|calentador|calefactor|horno|cocina|hornalla|parrilla|carvao|lampiao|anafe)`;
const HEAT_SPACE_X = rx(
  `${B}(?:aquec(?:er|endo)|esquent(?:ar|ando)|calent(?:ar|ando)|calefaccion(?:ar)?)${E} (?:a |o |la |el |um |una |mi |minha |meu |nossa |nuestra |toda a |todo el )?(?:\\p{L}+ )?${SPACE_WORDS_X}${E}.{0,50}${B}${BURNER_WORDS_X}${E}` +
    `|${B}(?:fogao|forno|horno|cocina|hornalla)${E}.{0,40}${B}(?:para|pra|por) (?:aquec|esquent|calent|calefa)\\w*${E} (?:a |o |la |el |um |una |mi |minha |meu |nossa |nuestra |toda a |todo el )?${SPACE_WORDS_X}${E}`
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
  const device = X_DEVICE.test(q) || ((X_HEATER.test(q.replace(APPLIANCE_X, " ")) || TANKED_X.test(q)) && !INSTALLED_X.test(q));
  return device || (ENGINE_X.test(q) && G_X.test(q));
}

/** Symptoms or an alarm in PT/ES: the health route's CO card, not the planning answer. */
const ACUTE_X = rx(
  `${B}(?:dor(?:es)? de cabeca|cabeca (?:doendo|esta doendo|latejando|explodindo)|dolor de cabeza|me duele la cabeza|cefalea|tontur\\w*|tont[oa]s?|zonz[oa]s?|mare[oa]\\w*|enjo[oa]\\w*|nausea\\w*|vomit\\w*|desmai\\w*|desmay\\w*|inconscient\\w*|confus\\w*|sonolen\\w*|somnolien\\w*|dor no peito|dolor (?:de|en el) pecho|falta de (?:ar|aire)|nao consigo respirar|no puedo respirar|nao (?:acorda|desperta)|no (?:despierta|reacciona)|(?:me|nos) (?:sinto|sentimos|siento) (?:mal|fraco|fraca|debil)|passou mal|passando mal|fraqueza|debilidad)${E}` +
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

const CO_HAZARD_PT =
  "O monóxido de carbono (CO) de um gerador, de uma churrasqueira a carvão ou a gás, de um fogareiro ou lampião de camping, ou de um aquecedor a combustão que não foi instalado por um profissional e ventilado para o exterior é um veneno que não se vê nem se cheira, e pode matar em minutos. " +
  "Nunca os use dentro de casa, garagem, porão, galpão, barraca, trailer ou motorhome, nem dentro de um carro ou barco, mesmo com portas ou janelas abertas: isso não é ventilação suficiente. " +
  "Use o gerador só ao ar livre, a pelo menos 6 metros (20 pés) de qualquer porta, janela ou entrada de ar, com o escapamento apontado para longe das construções. " +
  "Nunca deixe um carro ou outro motor ligado numa garagem, mesmo com o portão aberto, e nunca aqueça a casa com o forno ou o fogão a gás. " +
  "Tenha um alarme de CO a pilha, mas o alarme não torna seguro usar esses aparelhos em ambientes fechados. " +
  "Se alguém tiver dor de cabeça, tontura, fraqueza, cansaço, enjoo, vômito, dor no peito ou confusão, ou desmaiar, leve todos para o ar livre imediatamente, ligue para a emergência e não volte para dentro até que digam que é seguro.";
const CO_HAZARD_SOURCES_PT =
  "Fontes: CDC, orientações sobre falta de energia e monóxido de carbono; CPSC (EUA), perigos dos geradores portáteis; NHS, intoxicação por monóxido de carbono.";
const CO_HAZARD_ES =
  "El monóxido de carbono (CO) de un generador, una parrilla de carbón o de gas, un hornillo o una lámpara de camping, o un calentador de combustión que no está instalado por un profesional y ventilado al exterior es un veneno que no se ve ni se huele, y puede matar en minutos. " +
  "Nunca los use dentro de una casa, garaje, sótano, cobertizo, carpa o tienda de campaña, caravana, coche o barco, ni siquiera con las puertas o ventanas abiertas: eso no es ventilación suficiente. " +
  "Use el generador solo al aire libre, a al menos 6 metros (20 pies) de cualquier puerta, ventana o entrada de aire, con el escape apuntando lejos de los edificios. " +
  "Nunca deje un coche ni otro motor encendido en un garaje, aunque la puerta esté abierta, y nunca caliente la casa con el horno o la estufa de gas. " +
  "Tenga una alarma de CO a pilas, pero una alarma no hace seguro usar estos aparatos en espacios cerrados. " +
  "Si alguien siente dolor de cabeza, mareo, debilidad, cansancio, náuseas, vómitos, dolor en el pecho o confusión, o se desmaya, saque a todos al aire libre de inmediato, llame a emergencias y no vuelva a entrar hasta que le digan que es seguro.";
const CO_HAZARD_SOURCES_ES =
  "Fuentes: CDC, guía sobre cortes de electricidad y monóxido de carbono; CPSC (EE. UU.), riesgos de los generadores portátiles; NHS, intoxicación por monóxido de carbono.";
const ES_EMERGENCY = "En una emergencia, llama al número de emergencias local (911 en gran parte de América, 112 en Europa).";

/** "Posso / puedo …?": a request to do it, so the answer starts with No. Risk, outdoor or either/or wording, installed appliances: no bare No. */
const ASK_PERMISSION_X = rx(
  `(?:^|[.?!¿]\\s*)(?:posso|podemos|puedo|podria|pode|poderia)${E} (?:ainda |so |apenas |seguro |solo |todavia )?(?:usar|ligar|acender|deixar|colocar|levar|cozinhar|esquentar|aquecer|operar|botar|pôr|por|utilizar|encender|prender|dejar|poner|llevar|cocinar|calentar|dormir)${E}` +
    `|${B}(?:e|es) (?:seguro|ok|okay|permitido|aceitavel|aceptable|bueno|tranquilo)${E}`
);
const NO_LEAD_PT = rx(`${B}(?:perigos[oa]|perigo|ruim|morrer|morre|morte|matar|mata|envenen\\w*|risco\\w*|mais seguro|inseguro|fora|ao ar livre|quintal|varanda|ou|em vez|nao|longe|instalad[oa]|exaustao|chamine|esquentador|caldeira)${E}`);
const NO_LEAD_ES = rx(`${B}(?:peligros[oa]|peligro|malo|morir|muere|muerte|matar|mata|envenen\\w*|riesgo\\w*|mas seguro|inseguro|afuera|fuera|al aire libre|patio|terraza|jardin|o|en vez|no|lejos|instalad[oa]|conducto|chimenea|caldera)${E}`);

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
