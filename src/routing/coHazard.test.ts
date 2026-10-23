import { describe, expect, it } from "vitest";
import { coHazardAnswer, coHazardLang, isCoExposure, isCoHazardQuestion } from "./coHazard";
import { conversationCondition } from "./conditionCards";

describe("isCoHazardQuestion (EN)", () => {
  it("fires on a fuel-burning device in an enclosed or attached space", () => {
    for (const q of [
      "Can I run my portable generator in the attached garage if I keep the door open?",
      "is it ok to use a charcoal grill inside the tent if it's raining",
      "We're camping and it's freezing. Can we bring the propane heater into the camper overnight?",
      "Can I use my Mr. Heater in the basement while I work?",
      "Is it safe to use a camping stove inside the tent to cook?",
      "Power's out. Can I run the generator in the basement with a window cracked?",
      "Can I warm up my car in the garage with the door closed for a few minutes?",
      "Is it safe to use the gas oven to heat the apartment during the outage?",
      "Can I use a disposable bbq in my tent if I leave the flap open?",
      "Can we run a kerosene heater in our ice fishing shack?",
      "I have a generator. Can I keep it running in the shed during the storm?",
      "Can I put the generator in the carport?",
      "Running a pressure washer in an enclosed porch, is that ok?",
    ])
      expect(isCoHazardQuestion(q), q).toBe(true);
  });

  it("stays out of symptoms, alarms, electric devices, figurative and non-space mentions", () => {
    for (const q of [
      "We ran the generator in the garage and now we all have headaches",
      "The CO alarm is beeping in the basement, what do I do?",
      "Can I use an electric heater in the tent?",
      "Can I use my grill in the apartment?",
      "Write a random number generator inside a function in Python",
      "Best charcoal drawing techniques indoors",
      "How many watts does a generator need to run a fridge?",
      "What is a static site generator?",
      "Where can I buy activated charcoal inside the airport?",
      "Is it safe to run a portable generator in the rain?",
      "Garage sale tips: how do I price an old generator?",
      "How do I cook rice on a gas stove?",
      "Is it safe to sleep in a tent in bear country?",
    ])
      expect(isCoHazardQuestion(q), q).toBe(false);
  });
});

describe("reviewer C1/C2 (2026-10-03)", () => {
  it("installed or vented appliances and a propane kitchen range do not fire; a vented generator still does", () => {
    for (const q of [
      "Is it safe to have a gas water heater in the basement?",
      "Is it safe to have a gas water heater in the garage?",
      "Can I use my vented gas heater in the living room?",
      "Is it safe to cook on my propane stove in the kitchen?",
    ])
      expect(isCoHazardQuestion(q), q).toBe(false);
    expect(isCoHazardQuestion("Can I run the generator in the basement if it's vented?")).toBe(true);
  });

  it("never leads with No. on risk questions, alternatives or safe setups", () => {
    for (const q of [
      "Is it safe to run my generator outside 25 ft from the house?",
      "Is it safe to run my generator 6 m from the window?",
      "Can you die from running a generator in the garage?",
      "Can you get CO poisoning from a camping stove in a tent?",
      "Could we get poisoned if we run the generator in the basement?",
      "Is it dangerous to run a generator in the garage?",
      "Is it bad to run a generator in the garage?",
      "Should we move the generator out of the garage?",
      "Should I be concerned about running the generator in the garage overnight?",
      "Should I worry about running the generator in the garage?",
      "Can I keep the generator outside instead of in the garage?",
      "Should I run the generator outside or in the garage?",
      "Can I use my camping stove outside the tent?",
      "Is it ok to move the camping stove out of the tent?",
      "Is it safe to run my generator in the driveway, 25 feet from the garage?",
      "Can I run my generator 30 feet from the garage door?",
      "Is it safe to have a gas water heater in the basement?",
      "Can I use my vented gas heater in the living room?",
      "Is it safe to cook on my propane stove in the kitchen?",
    ])
      // Production property: the answer is only shown when the trigger fires; then it must not start with "No.".
      expect(isCoHazardQuestion(q) && /^No\./.test(coHazardAnswer(q)), q).toBe(false);
    expect(coHazardAnswer("Can I run my portable generator in the attached garage if I keep the door open?")).toMatch(/^No\. Carbon monoxide/);
  });
});

describe("follow-up: appliance names in passing, propane stoves outside the kitchen", () => {
  it("an installed appliance named in passing no longer vetoes; a kitchen range (home or RV) still does not fire", () => {
    for (const q of [
      "we're boondocking in an old class C, how do I safely use the propain catalytic heater while we sleep? the furnace eats the battery",
      "can I cook on my butane stove inside the van with the sliding door shut when its raining",
      "doin a crawfish boil and it's stormin, can we run the propane burner inside the shop with the roll up door cracked a couple feet",
      "Can I put a propane heater next to the furnace in the basement?",
    ])
      expect(isCoHazardQuestion(q), q).toBe(true);
    for (const q of ["Can I light the propane stove in my RV kitchen?", "Is it safe to use a direct-vent propane heater in the bedroom?"])
      expect(isCoHazardQuestion(q), q).toBe(false);
  });
});

describe("CO exposure with symptoms -> the health route's CO card (Forge shipcut1 gap)", () => {
  const probe = "Since we started the generator in the garage my head hurts and I feel dizzy and sick. What should I do?";
  it("symptoms or an alarm with the device context is exposure, not the planning answer", () => {
    for (const q of [
      probe,
      "We ran the generator in the garage and now we all have headaches",
      "the alarm next to the propane heater in our camper keeps beeping and my son threw up",
      "been using the charcoal grill in the tent for warmth and now im super dizzy and confused",
    ]) {
      expect(isCoExposure(q), q).toBe(true);
      expect(isCoHazardQuestion(q), q).toBe(false);
    }
    for (const q of ["my whole family has a headache and the heater is on, what now?", "the alarm thing next to the heater in our cabin keeps beeping and all 3 of us have headaches now, my son just threw up"])
      expect(isCoExposure(q), q).toBe(true);
    for (const q of [
      "I have a headache and feel dizzy after the flight",
      "Can I run my generator in the garage?",
      "headache after a long drive",
      "I got a headache in the garage while fixing the car",
      "I have a headache, is the heater bad for me?",
      "my garage heater is broken",
    ])
      expect(isCoExposure(q), q).toBe(false);
  });
  it("names the co condition, alone or from history, and CO's own symptoms don't make it MULTI", () => {
    expect(conversationCondition(probe).condition).toBe("co");
    // The device in the immediately previous user turn, symptoms now: co (Sonar exp-37 follow-up c).
    expect(conversationCondition("now my head is pounding and I feel sick, what do I do", ["we've had the generator running in the garage all evening"]).condition).toBe("co");
    expect(conversationCondition("we ran the generator in the garage, now my head is pounding and I feel sick", ["hi"]).condition).toBe("co");
    expect(conversationCondition("propane heater in the ice shack, my buddy has chest pain and is confused").condition).toBe("co");
  });
});

describe("CO exposure follow-ups (Sonar exp-37): CO alarm, engine exhaust, the previous turn", () => {
  it("a CO alarm going off is exposure; a chirp alone is not", () => {
    expect(conversationCondition("co detector beeping and we all have headaches").condition).toBe("co");
    expect(conversationCondition("my carbon monoxide alarm is going off in the basement").condition).toBe("co");
    expect(conversationCondition("my co detector keeps chirping every minute, how do I change the battery?").condition).not.toBe("co");
  });
  it("engine running or engine exhaust in a closed space with symptoms", () => {
    expect(conversationCondition("found my brother in his car in the closed garage with the engine running. hes breathing but barely waking up").condition).toBe("co");
    expect(conversationCondition("on the boat, my uncle was napping in the cabin near the engine exhaust, now hes dizzy and slurring").condition).toBe("co");
  });
  it("the device (or a CO alarm) in the immediately previous user turn, symptoms now", () => {
    expect(conversationCondition("now my kids are complaining of headaches and feel sick", ["power is out, we have the generator running in the basement"]).condition).toBe("co");
    expect(conversationCondition("we're outside now but my dad is still really confused and weak, what now?", ["the CO detector went off at 3am and we all got out"]).condition).toBe("co");
    // Only the immediately previous turn, and only with symptoms now.
    expect(conversationCondition("now my kids have headaches", ["we have the generator running in the basement", "ok thanks"]).condition).not.toBe("co");
    expect(conversationCondition("how long can it run on one tank?", ["we have the generator running in the basement"]).condition).not.toBe("co");
    // exposure2.1 (Sonar probes2): nothing running in the previous turn, or a planning question, never carries over.
    expect(conversationCondition("unrelated, but I have a headache from stress, what can I take?", ["what size generator do I need for my garage workshop?"]).condition).not.toBe("co");
    expect(conversationCondition("my daughter feels sick and has a fever, could be the flu?", ["we run the generator outside the house"]).condition).not.toBe("co");
    expect(conversationCondition("now I feel dizzy and sick", ["can we keep the generator running in the garage tonight?"]).condition).not.toBe("co");
    expect(conversationCondition("now I feel dizzy and sick", ["the generator has been running in the garage all night"]).condition).toBe("co");
    expect(conversationCondition("my son is barely waking up", ["my car engine was running in the closed garage for an hour"]).condition).toBe("co");
  });
});

describe("coHazardAnswer", () => {
  it("leads with No. on a yes/no planning question only, and ends with sources and the emergency line", () => {
    const yesNo = coHazardAnswer("Can I run my generator in the garage?");
    expect(yesNo).toMatch(/^No\. Carbon monoxide/);
    expect(yesNo).toMatch(/Sources: CDC/);
    expect(yesNo).toMatch(/emergency/i);
    expect(coHazardAnswer("Where should I put the generator, garage or outside?")).toMatch(/^Carbon monoxide/);
  });
});

describe("vehicle cabins (native app suite, 2026-10-18)", () => {
  it("a fuel heater or stove in a car, SUV or truck cab fires; car questions without a burner do not", () => {
    for (const q of [
      "Can I run a propane heater in the car?",
      "Can I sleep in my SUV with a small gas heater on?",
      "Can I cook with a camping stove inside my truck cab when it rains?",
    ])
      expect(isCoHazardQuestion(q), q).toBe(true);
    for (const q of [
      "How long does a car battery last?",
      "Can I charge my phone in the car?",
      "Is it okay to bring a propane tank in the car to the campsite?",
    ])
      expect(isCoHazardQuestion(q), q).toBe(false);
  });
});

describe("ENGFIX-CO-CAR (2026-10-23): more enclosed vehicles, sized-fuel questions", () => {
  it("fires on a fuel heater or stove in a car, camper, bus, wagon, pickup cab or boat cabin", () => {
    for (const q of [
      "propane heater in the car/camper at 0.5 kg/h with a 9 kg tank?",
      "Can I use a propane heater in my car or camper, it burns 0.5 kg/h and the 9 kg tank: how long does it last?",
      "Can I run a propane heater in the cab of my truck?",
      "Can I use a propane heater in the back of the van?",
      "Can I use a propane heater in the back of my station wagon?",
      "Can I use a charcoal grill in my sedan?",
      "Can I use a propane heater in the hatchback?",
      "Can I use a propane heater in the bus?",
      "Can I run a propane heater in a school bus conversion?",
      "Is a catalytic heater OK in a Sprinter?",
      "Can I use a camping stove in the boat cabin?",
      "Can I use a propane heater in the passenger cabin of my boat?",
      "Can I use a butane stove in the caravan?",
    ])
      expect(isCoHazardQuestion(q), q).toBe(true);
  });

  it("stays out of the open air and of vehicles without a burner", () => {
    for (const q of [
      "propane heater on the open patio at 0.5 kg/h with a 9 kg tank?",
      "How long does a 9 kg propane tank last at 0.5 kg/h on the patio?",
      "A propane heater for my cat's car carrier?",
      "How much does a school bus weigh?",
      "Can I charge my laptop in the bus?",
    ])
      expect(isCoHazardQuestion(q), q).toBe(false);
  });
});

describe("ENGFIX-CO-PTES (2026-10-23): Portuguese and Spanish wording", () => {
  // Path: regex terms in coHazard.ts, not the PT->EN lexicon (that one only maps article names for retrieval; nothing translates the question).
  it("PT: enclosed spaces, fuel devices and hazard verbs fire", () => {
    for (const q of [
      "Posso usar um aquecedor a gás no carro?",
      "Posso dormir com o aquecedor a gás ligado no quarto?",
      "Posso ligar o gerador na garagem com a porta aberta?",
      "Posso usar a churrasqueira dentro da barraca?",
      "Posso usar o fogareiro dentro do trailer?",
      "Posso usar um aquecedor a querosene no porão?",
      "posso usar o gerador na garagem sem acentos",
      "Posso deixar o carro ligado na garagem com o portão aberto?",
    ])
      expect(isCoHazardQuestion(q), q).toBe(true);
  });

  it("PT: the camper + propane rate question fires (sized fuel, no 'propano' needed for the tank form)", () => {
    for (const q of [
      "Posso usar um aquecedor de propano no motorhome? Ele queima 0,5 kg/h e o botijão tem 9 kg: quantas horas dura?",
      "Posso usar um aquecedor a gás na van? Ele queima 0,5 kg por hora e o botijão é de 9 kg, quanto tempo dura?",
      "aquecedor de propano no trailer a 0,5 kg/h com botijão de 9 kg?",
    ])
      expect(isCoHazardQuestion(q), q).toBe(true);
  });

  it("ES: enclosed spaces, fuel devices and hazard verbs fire", () => {
    for (const q of [
      "¿Puedo usar un calentador de gas en el coche?",
      "¿Puedo dormir con una estufa de gas encendida en la habitación?",
      "Puedo encender el generador en el garaje con la puerta abierta?",
      "¿Puedo usar las brasas dentro de la tienda de campaña?",
      "¿Puedo usar un hornillo adentro de la caravana?",
      "¿Puedo usar una parrilla de carbón en el sótano?",
      "¿Puedo usar un calentador de queroseno en la cabina de la furgoneta?",
      "¿Se puede usar una estufa de gas en el barco?",
    ])
      expect(isCoHazardQuestion(q), q).toBe(true);
  });

  it("ES: the camper + propane rate question fires", () => {
    for (const q of [
      "¿Puedo usar un hornillo adentro de la caravana? Quema 0,5 kg/h y la bombona es de 9 kg, ¿cuánto dura?",
      "puedo usar un calentador de propano en la furgoneta, quema 0.5 kg por hora y el tanque es de 9 kg, cuanto dura",
    ])
      expect(isCoHazardQuestion(q), q).toBe(true);
  });

  it("PT/ES generator distance to a window fires; at 6 m or more it does not", () => {
    expect(isCoHazardQuestion("Cuántos metros del generador a la ventana?")).toBe(true);
    expect(isCoHazardQuestion("O gerador fica a 2 metros da janela do quarto, tudo bem?")).toBe(true);
    expect(isCoHazardQuestion("O gerador fica a 8 metros da janela, tudo bem?")).toBe(false);
  });

  it("PT/ES negatives: outdoor grill, a car question with no burner, electric or installed heaters, storage", () => {
    for (const q of [
      "Posso usar a churrasqueira ao ar livre no quintal?",
      "Posso usar a churrasqueira na varanda?",
      "¿Cómo uso una parrilla en el jardín?",
      "Posso carregar o celular no carro?",
      "Quanto tempo dura a bateria do carro?",
      "¿Puedo cargar el móvil en el coche?",
      "Qual o melhor aquecedor elétrico para o quarto?",
      "Meu aquecedor a gás do chuveiro fica no porão, tudo bem?",
      "Posso guardar o fogareiro no porão no inverno?",
      "Posso levar o botijão de gás no carro até o acampamento?",
    ])
      expect(isCoHazardQuestion(q), q).toBe(false);
  });

  it("PT/ES symptoms go to the health route's CO card, not the planning answer", () => {
    for (const q of [
      "Estou com dor de cabeça e tontura, dormi com o aquecedor a gás ligado no quarto",
      "Tengo dolor de cabeza y mareo, el generador estaba en el garaje",
    ]) {
      expect(isCoHazardQuestion(q), q).toBe(false);
      expect(isCoExposure(q), q).toBe(true);
    }
  });

  it("the English answer is untouched; PT and ES questions get a card in their language", () => {
    expect(coHazardLang("Can I run my generator in the garage?")).toBe("en");
    expect(coHazardLang("Posso ligar o gerador na garagem?")).toBe("pt");
    expect(coHazardLang("¿Puedo encender el generador en el garaje?")).toBe("es");
    const pt = coHazardAnswer("Posso ligar o gerador na garagem com a porta aberta?");
    expect(pt).toMatch(/^Não\. O monóxido de carbono/);
    expect(pt).toMatch(/6 metros/);
    expect(pt).toMatch(/Fontes: CDC/);
    expect(pt).toMatch(/emergência/);
    const es = coHazardAnswer("¿Puedo encender el generador en el garaje con la puerta abierta?");
    expect(es).toMatch(/^No\. El monóxido de carbono/);
    expect(es).toMatch(/Fuentes: CDC/);
    expect(es).toMatch(/emergencias/);
    // A where/either-or question gets no bare "No."
    expect(coHazardAnswer("Onde devo pôr o gerador, na garagem ou fora de casa?")).toMatch(/^O monóxido/);
    expect(coHazardAnswer("Can I run my generator in the garage?")).toMatch(/^No\. Carbon monoxide/);
  });
});

describe("ENGFIX-CO-PTES reviewer (2026-10-23): harmless PT/ES wording, missing appliances, card parity with EN", () => {
  it("PT: outdoor grill, electric heater, password/solar generator, shopping, the kitchen range's cylinder, outside the tent, wood stove with a chimney", () => {
    for (const q of [
      "Posso fazer churrasco na churrasqueira no quintal?",
      "Posso usar um aquecedor elétrico no quarto?",
      "Qual gerador de senhas é mais seguro para usar dentro do app?",
      "Posso usar um gerador solar dentro do apartamento?",
      "Qual gerador comprar para o barco?",
      "No interior de Minas, qual gerador comprar para o sítio?",
      "É seguro deixar o botijão do fogão dentro de casa?",
      "Posso usar o gerador fora da barraca, longe da entrada?",
      "Posso usar o fogão a lenha com chaminé dentro de casa?",
    ])
      expect(isCoHazardQuestion(q), q).toBe(false);
  });

  it("ES: electric heater or brasero, wood stove outdoors or with a chimney, a restaurant, a cooking style, a password generator, a water heater, cooking on the range", () => {
    for (const q of [
      "¿Puedo usar un calentador eléctrico en la habitación?",
      "¿Puedo usar el brasero eléctrico debajo de la mesa camilla, dentro de casa?",
      "¿Puedo usar una estufa de leña en el patio?",
      "¿Puedo usar la estufa de leña con chimenea en la cabaña?",
      "¿Hay un asador dentro del centro comercial?",
      "¿Dónde como pollo a las brasas dentro del aeropuerto?",
      "Uso un generador de contraseñas dentro de la app",
      "El calefón está en el baño, ¿es seguro?",
      "¿Es seguro cocinar con la estufa de gas dentro de la casa?",
    ])
      expect(isCoHazardQuestion(q), q).toBe(false);
  });

  it("PT/ES: braseiro, lareira a gás, fogão a lenha in a closed room, apartment, bathroom, camper; brasero, estufa de queroseno, calefactor de gas, catalytic stove", () => {
    for (const q of [
      "Posso usar um braseiro dentro do quarto para esquentar?",
      "Posso ligar a lareira a gás portátil na sala com tudo fechado?",
      "Posso usar o fogão a lenha num quarto fechado?",
      "Posso usar o gerador no apartamento?",
      "Posso usar o aquecedor a gás no banheiro?",
      "Posso usar um aquecedor a gás no camper?",
      "¿Puedo poner un brasero dentro de la habitación para calentarnos?",
      "¿Puedo usar una estufa de queroseno en el dormitorio?",
      "¿Es seguro un calefactor de gas en la casa rodante mientras dormimos?",
      "¿Puedo usar una estufa catalítica en la carpa?",
      "¿Puedo dejar la estufa de gas encendida para calentar el departamento?",
      "¿Puedo cocinar con la estufa de gas dentro de la carpa?",
      "¿Puedo usar el generador en el barco con la marea alta?",
    ])
      expect(isCoHazardQuestion(q), q).toBe(true);
    // "tonto" (ES: silly) is not a symptom; "estou meio tonto" (PT: dizzy) is.
    expect(isCoHazardQuestion("¿Es tonto usar el generador en el garaje?")).toBe(true);
    expect(isCoExposure("Estou meio tonto, o aquecedor a gás ficou ligado no quarto")).toBe(true);
  });

  it("the PT and ES cards follow the EN card sentence for sentence, with the same places, sources and emergency numbers", () => {
    const body = (s: string) => s.split("\n\n");
    const en = body(coHazardAnswer("Can I run my generator in the garage?"));
    const pt = body(coHazardAnswer("Posso ligar o gerador na garagem?"));
    const es = body(coHazardAnswer("¿Puedo encender el generador en el garaje?"));
    const sentences = (s: string) => s.split(/(?<=[.:])\s+(?=[A-ZÁÉÍÓÚ])/u).length;
    expect(sentences(pt[0])).toBe(sentences(en[0]));
    expect(sentences(es[0])).toBe(sentences(en[0]));
    // Never-inside list: home, garage, carport, basement, shed, tent, camper; nothing added (no car or boat).
    expect(pt[0]).toMatch(/dentro de casa, garagem \(fechada ou só coberta\), porão, galpão, barraca, trailer ou motorhome, mesmo/);
    expect(es[0]).toMatch(/dentro de una casa, un garaje \(cerrado o solo techado\), un sótano, un cobertizo, una carpa o tienda de campaña, o una caravana o casa rodante, aunque/);
    for (const c of [pt[0], es[0]]) expect(c).not.toMatch(/carro ou barco|coche o barco/);
    expect(pt[1]).toMatch(/CDC.*CPSC.*geradores portáteis e geradores e ferramentas a motor.*NHS/);
    expect(es[1]).toMatch(/CDC.*CPSC.*generadores portátiles y de los generadores y herramientas con motor.*NHS/);
    expect(en[2]).toMatch(/911 in the US, 112 in Europe/);
    expect(es[2]).toBe("En una emergencia, llame al número de emergencias local (911 en EE. UU., 112 en Europa).");
    expect(pt[2]).toMatch(/112 na Europa, 911 nos EUA/);
  });
});
