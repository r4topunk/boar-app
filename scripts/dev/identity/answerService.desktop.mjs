// Stand-in for src/routing/answerService.ts in the identity check (scripts/dev/identity-check.mjs): the same exports,
// backed by the createAnswerer() the check built on the boar-eval desktop-node shims (node-llama-cpp generation).
// Both paths under test (the chat's runChatAnswer and eval/answerEval.ts) import answer() from here.
const svc = () => {
  const s = globalThis.__boarIdentity;
  if (!s) throw new Error("identity check: desktop answer service not set up");
  return s;
};
export const answer = (req, onEvent, ctx) => svc().answer(req, onEvent, ctx);
export const deepen = (...a) => svc().deepen(...a);
export const effectiveAnswerModel = (...a) => svc().effectiveModel(...a);
export function registerGeoProviders() {}
