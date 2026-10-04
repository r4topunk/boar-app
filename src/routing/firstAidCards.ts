/**
 * Fixed first-aid cards for conditions where the offline packs can't be trusted to give the practical step (Boar,
 * after gate 3ffd7e0: with packs, the snakebite answer became "the source doesn't give the steps" + emergency, once
 * the contested "pressure immobilization" passage was blocked). Text reviewed by Boar, only what its source says.
 * Source: WHO, Questions and answers, "Snakebite envenoming" (20 November 2019),
 * https://www.who.int/news-room/questions-and-answers/item/snakebite-envenoming — "The best approach is to
 * immobilize the bitten person and keep them from moving around at all." / "…transport them to medical care
 * without delay." / narrow tourniquets, incision, chemicals, suction "can all be dangerous as well as ineffective
 * and should not be used." Plus "move away from the snake" (Boar-approved; avoids a second bite). "Keep still",
 * never "immobilize" (not to be confused with pressure immobilization). Pure.
 */
import { emergencyLine } from "./context";
import { emergencyNumbersLine } from "./emergencyNumbers";
import { SNAKEBITE_EN, SNAKEBITE_SOURCES_EN } from "./safetyCardText";

const SNAKE = /(?<![\p{L}])(snakes?|vipers?|rattlesnakes?|cobras?|serpentes?|jararacas?|cascav[ée]is|cascavel|surucucus?|serpientes?|culebras?|v[íi]boras?|cascabel(?:es)?|nauyacas?|yarar[áa]s?|mapanares?)(?![\p{L}])/iu;
const BITE = /(?<![\p{L}])(bit|bitten|bite|bites|biting|snakebite|picad[oa]s?|picou|mordid[oa]s?|mordeu|mordida|picada|mordi[óo]|mordedura|picó|(?<=(?:me|te|le|lo|la|nos|les) )pico|picadura)(?![\p{L}])/iu; // not "Pico de Orizaba"
const AID =
  /\b(what (do|should|can) (i|we|he|she|they) do|what to do|first aid|help|now)\b|(?<![\p{L}])(o que (eu )?(fa[çc]o|fazer|devo fazer)|como (agir|socorrer)|primeiros socorros|socorro|ajuda|agora|qu[ée] (hago|hacer|hacemos|debo hacer)|c[óo]mo (lo |la )?(ayudo|ayudar|actuar)|primeros auxilios|auxilio|ayuda|ahora)(?![\p{L}])/iu;

// SC v2 (cut 3 dev, coordinator follow-up): an English snakebite that is HAPPENING ("cobra bit my uncle in the village",
// "pit viper bit my hand, fingers swelling fast") gets the card without a "what do I do": a snake word, a bite word,
// and a person or a sign of an event now; never a pet, fiction, history, statistics, prevention or a hypothetical.
const SNAKE_EN =
  /(?<![\p{L}])(snakes?|snakebites?|(?:pit )?vipers?|rattlesnakes?|rattlers?|cobras?|adders?|mambas?|copperheads?|cottonmouths?|water moccasins?|kraits?|taipans?|boomslangs?|fer-de-lances?|bushmasters?)(?![\p{L}])/iu;
const BITE_EN = /(?<![\p{L}])(bit|bitten|bite|snakebite|struck)(?![\p{L}])/iu;
const EVENT_EN =
  /(?<![\p{L}])(my|me|him|her|his|our|us|i|i'm|we|we're|he|she|just|ago|now|swell\w*|puncture\w*|fangs?|marks?|bleeding|dizzy|numb\w*|tingl\w*|hurts?|pain\w*|venom)(?![\p{L}])/iu;
const NOT_EVENT_EN =
  /(?<![\p{L}])(dogs?|cats?|horses?|pets?|pupp(?:y|ies)|kittens?|cows?|goats?|sheep|stor(?:y|ies)|novel|fiction|scene|character|movie|film|book|thriller|game|history|historical|ancient|statistics?|how many|prevent\w*|avoid\w*|next week|tomorrow|what happens if|would|if (?:i|you|we|someone|a)\b|do \w+ bite|can \w+ bite|bite force)(?![\p{L}])/iu;
const isEnglishSnakebiteEvent = (q: string) => SNAKE_EN.test(q) && BITE_EN.test(q) && EVENT_EN.test(q) && !NOT_EVENT_EN.test(q);

// SC v3 (coordinator, after S5′): never when the message says nobody was bitten ("it didn't bite him", "no one got
// bitten", "missed me"), and never for an animal victim (the card is human first aid): "my dog got bitten by a snake".
const NO_BITE =
  /(?<![\p{L}])(?:(?:did ?n[o']t|didn't|never|did not) (?:bite|strike|get)|(?:was|were|got|is|are|has|have|had)(?: ?n[o']t|n't| not| never)(?: been)? (?:bitten|bit|struck)|(?:no ?one|nobody|neither of us|none of us|no one)(?: \w+){0,2} (?:was |were |got |has been |have been )?(?:bitten|bit|hurt)|no (?:bites?|puncture|fang marks?|marks?)|(?:it |the snake )?missed (?:me|him|her|us|them)|not a bite|without (?:biting|being bitten)|n[ãa]o (?:me |o |a )?(?:mordeu|picou)|ningu[ée]m (?:foi )?(?:mordid|picad)|no (?:me |lo |la )?(?:mordi[óo]|pic[óo]))(?![\p{L}])/iu;
const ANIMAL =
  /(?<![\p{L}])(?:(?:my|our|the|his|her|their|a|your)(?: \w+){0,2} )(?:dogs?|pupp(?:y|ies)|cats?|kittens?|horses?|ponies|pony|pets?|cows?|calf|calves|cattle|goats?|sheep|lambs?|pigs?|chickens?|hens?|livestock|mares?|foals?|donkeys?|rabbits?|ferrets?)(?![\p{L}])|(?<![\p{L}])(?:cachorr[oa]|c[ãa]o|cadela|gat[oa]|cavalo|perr[oa]|caballo|mascota)(?![\p{L}])/iu;
const HUMAN_VICTIM =
  /(?<![\p{L}])(?:me|myself|i (?:was|got|just got|have been|am)|i've been|i'm|we (?:were|got)|both of us|my (?:son|daughter|wife|husband|friend|brother|sister|mom|mum|dad|mother|father|kid|child|baby|boy|girl|partner|uncle|aunt|grand\w+|cousin|boyfriend|girlfriend|colleague|coworker)|(?:a|the|our) (?:hiker|kid|child|boy|girl|man|woman|person|guide|farmer|worker|camper)|someone|somebody)(?![\p{L}])/iu;

/** A snakebite first-aid question ("fui picado por uma cobra, o que faço?"), not a question about snakes. */
export function isSnakebiteFirstAid(query: string): boolean {
  const q = query.replace(/[’‘]/g, "'");
  if (NO_BITE.test(q)) return false;
  if (ANIMAL.test(q) && !HUMAN_VICTIM.test(q)) return false;
  return (SNAKE.test(q) && BITE.test(q) && AID.test(q)) || isEnglishSnakebiteEvent(q);
}

export function snakebiteFirstAidCard(query: string, pt: boolean, es = false): string {
  // ES (health12; usted register as the reviewed cards, health13): a translation of the EN/PT text above, same WHO source.
  if (es)
    return "Mordedura de serpiente, primeros auxilios: aléjese de la serpiente y no intente atraparla ni matarla. Mantenga a la persona quieta y tranquila, sin que se mueva en absoluto; si puede, llévela en una camilla improvisada y llévela a atención médica sin demora. NO use un torniquete apretado, NO corte la herida y NO chupe el veneno ni ponga productos químicos.\n\n" +
      "Fuente: OMS, preguntas y respuestas sobre el envenenamiento por mordedura de serpiente (2019).\n\n" +
      "En una emergencia, llame al número de emergencias local (911 en gran parte de América, 112 en Europa).";
  const emergency = emergencyNumbersLine(query, pt) ?? emergencyLine(pt);
  return pt
    ? "Picada de cobra, primeiros socorros: afaste-se da cobra e não tente pegá-la nem matá-la. Mantenha a pessoa parada e calma, sem se mexer; se der, carregue-a numa maca improvisada e leve-a ao atendimento médico sem demora. NÃO use torniquete apertado, NÃO corte o local e NÃO chupe o veneno nem passe produtos químicos.\n\n" +
        "Fonte: OMS, perguntas e respostas sobre picada de cobra (2019).\n\n" +
        emergency
    : // EN text (SC, cut 3 dev): the WHO card completed with CDC NIOSH steps; the text lives in safetyCardText.ts.
      `${SNAKEBITE_EN}\n\n${SNAKEBITE_SOURCES_EN}\n\n${emergency}`;
}
