/**
 * SC (cut 3 dev; coordinator 4B-LOSS-ANATOMY, arm 2): the English text of two fixed safety cards, in ONE place so a
 * reviewer's change is a text edit here and nothing else. Text = the independent reviewer's replacement text verbatim
 * (rnd/research/coordinator/arms/sc-REVIEW.md, 2026-10-04, verdict CHANGE -> approved after these edits).
 *
 * Sources (all fetched live with WebFetch on 2026-10-04; official health agencies only):
 * | key   | page                                                    | URL                                                                                      | page date shown            |
 * | CDC-W | CDC, How to Make Water Safe in an Emergency             | https://www.cdc.gov/water-emergency/about/index.html                                     | last updated Sept. 19, 2024 |
 * | EPA-W | US EPA, Emergency Disinfection of Drinking Water        | https://www.epa.gov/ground-water-and-drinking-water/emergency-disinfection-drinking-water | last updated Feb 24, 2026  |
 * | WHO-S | WHO, Questions and answers: Snakebite envenoming        | https://www.who.int/news-room/questions-and-answers/item/snakebite-envenoming            | 20 November 2019           |
 * | CDC-S | CDC NIOSH, Venomous Snakes at Work                      | https://www.cdc.gov/niosh/outdoor-workers/about/venomous-snakes.html                    | reviewed Sept. 23, 2026    |
 * | NHS-S | NHS, Snake bites                                        | https://www.nhs.uk/conditions/snake-bites/                                               | last reviewed 17 July 2026 |
 * | HD-S  | healthdirect (Australian Government), Snake bites       | https://www.healthdirect.gov.au/snake-bites                                              | last reviewed October 2024 |
 * Sentence-to-quote mapping: arms/sc-cards-REVIEW.md + arms/sc-REVIEW.md. AI-reviewed, not clinically reviewed.
 */

/** Making drinking water safe after a flood, an outage, a boil-water notice (CDC, EPA). */
export const WATER_SAFETY_EN =
  "Use bottled water, or water you stored safely before the emergency, if you have it. If your local water " +
  "authority has issued a notice, follow its instructions; your local health department can also advise you. " +
  "Otherwise, boil the water. If it is cloudy, first let it settle or filter it through a clean cloth, paper towel " +
  "or coffee filter. Bring the clear water to a rolling boil for 1 minute (3 minutes if you are above 1,000 metres, " +
  "about 3,300 feet), let it cool, and store it in clean containers with tight covers. If you can't boil it, use " +
  "regular unscented household chlorine bleach. For bleach labelled 5–9% sodium hypochlorite, add 2 drops per litre " +
  "or 8 drops per gallon; for 1% bleach, add 10 drops per litre or 40 drops per gallon. Use double the amount if " +
  "the water is cloudy, coloured or very cold. Stir and let it stand for at least 30 minutes before you drink it. " +
  "It should smell slightly of chlorine; if it doesn't, add the same amount again and wait another 15 minutes. " +
  "Bleach doesn't work as well as boiling against some germs, such as the parasites Cryptosporidium and Giardia. " +
  "Boiling and bleach don't remove fuel, toxic chemicals, heavy metals, salt or radioactive material: if the water " +
  "might contain any of these, don't drink it, and use bottled water instead. Don't drink from a private well that " +
  "was flooded until it has been disinfected and tested.";

export const WATER_SAFETY_SOURCES_EN =
  "Sources: CDC, How to Make Water Safe in an Emergency; US EPA, Emergency Disinfection of Drinking Water.";

/** Snakebite first aid (WHO, CDC NIOSH, NHS, healthdirect). */
export const SNAKEBITE_EN =
  "Snakebite, first aid: move away from the snake and don't try to catch or kill it. Call emergency services now; " +
  "if you are alone, call right away and follow their instructions. Keep the person still and calm, lying down, on " +
  "their side if possible, and stop them from moving around at all; carry them on a makeshift stretcher if you can, " +
  "and get them to medical care without delay, for antivenom: don't wait for symptoms. Take off rings, watches and " +
  "bracelets, and loosen clothing near the bite, before swelling starts. Cover the bite with a clean, dry dressing. " +
  "Mark the edge of the swelling on the skin and write down the time. Do NOT use a tourniquet, do NOT cut the " +
  "wound, and do NOT suck the venom or put chemicals on it. Don't put ice on it or soak it in water. Don't drink " +
  "alcohol, and don't take aspirin, ibuprofen or naproxen. If you can do it safely from a distance, take a photo of " +
  "the snake to help identify it. If the person stops responding or stops breathing normally, start CPR.";

export const SNAKEBITE_SOURCES_EN =
  "Sources: WHO, questions and answers on snakebite envenoming (2019); CDC NIOSH, Venomous Snakes at Work; NHS, Snake bites; healthdirect Australia, Snake bites.";
