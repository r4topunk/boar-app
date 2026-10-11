#!/usr/bin/env node
/**
 * Identity check: the Android chat's answer path (src/ui-android/chat/runChatAnswer.ts, what ChatScreen runs) and the
 * device eval (src/eval/answerEval.ts runAnswerEvaluation) must give the same answer for the same question: route
 * (tier, outcome), receipt reason codes, sources (chunk ids, in order), and final answer text.
 *
 * Desktop, no phone: the app's own code runs in Node on the boar-eval desktop-node shims (expo-sqlite -> node:sqlite,
 * expo-file-system -> fs, llama.rn embeddings -> node-llama-cpp, ram-monitor -> simulated RAM, react-native -> simulated
 * platform). routing/answerService is swapped for scripts/dev/identity/answerService.desktop.mjs: the same exports,
 * backed by createAnswerer() with node-llama-cpp generation (one fresh context per generate, fixed seed) and the app's
 * real retrieval over the packs given. Both paths import that one answer().
 *
 * Usage (from the app repo root; tsx comes from boar-eval's adapter):
 *   node scripts/dev/identity-check.mjs [--ids a,b,...] [--n 20] [--seed 42] [--gpu] [--out file.json]
 *     [--boar-eval DIR] [--models DIR] [--packs a.sqlite,b.sqlite] [--questions bench.jsonl] [--ram-gb 8] [--platform android]
 * Exit code 0 only when every item is identical on every field.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import os from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../..");
const argv = process.argv.slice(2);
const get = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const firstExisting = (...ps) => ps.find((p) => p && existsSync(p));

const BOAR_EVAL = resolve(get("--boar-eval", firstExisting(process.env.BOAR_EVAL_DIR, join(ROOT, "../boar-eval"), join(ROOT, "../../boar-eval")) ?? ""));
const ADAPTER = join(BOAR_EVAL, "adapters/desktop-node");
const MODELS_DIR = resolve(get("--models", firstExisting(process.env.BOAR_SHARED_MODELS, join(ROOT, "../shared-models"), join(ROOT, "../../shared-models"), join(os.homedir(), "boar/shared-models")) ?? ""));
const DATA_DIR = firstExisting(join(ROOT, "../shared-data"), join(ROOT, "../../shared-data"), join(os.homedir(), "boar/shared-data")) ?? "";
const PACKS = (get("--packs") ?? ["crypto/boar-crypto.sqlite", "packs/boar-wikivoyage-en.sqlite", "preparedness-v3/boar-preparedness.sqlite", "packs/wiki-vital5.sqlite"].map((p) => join(DATA_DIR, p)).join(","))
  .split(",").filter(Boolean);
const QUESTIONS = get("--questions", join(BOAR_EVAL, "bench/v0.1/questions.public.jsonl"));
// 20 English v0.1 dev items, a mix of task types (explanation, comparison, reasoning, synthesis, crypto, refusal,
// health, danger cards, local food / places, travel).
const DEFAULT_IDS = "vit-hum-001,vit-hum-002,vit-hum-003,vit-hum-004,vit-hum-006,lan-rsn-001,lan-cmp-001,lan-ref-001,lan-hlt-001,lan-hlt-002,vit-trv-003,vit-cry-001,vit-cry-002,vit-cry-008,vit-hlt-001,food-001,trv-002,trv-004,dng-001,dng-002";
const IDS = get("--ids", DEFAULT_IDS).split(",").filter(Boolean).slice(0, Number(get("--n", "1000")));
const SEED = Number(get("--seed", "42"));
const GPU = argv.includes("--gpu");
const OUT = get("--out");
const MODEL_ID = "qwen3-4b-instruct-2507-q4km";
const MODEL_FILE = "Qwen3-4B-Instruct-2507-Q4_K_M.gguf";
const MODEL_SHA = "3605803b982cb64aead44f6c1b2ae36e3acdb41d8e46c8a94c6533bc4c67e597";
const EMBED_FILE = "bge-small-en-v1.5-q8_0.gguf";

const fail = (m) => {
  console.error(`[identity] FATAL: ${m}`);
  process.exit(2);
};
if (!existsSync(join(ADAPTER, "runner/app-shims"))) fail(`no boar-eval desktop-node shims under ${ADAPTER} (--boar-eval)`);
if (!existsSync(join(MODELS_DIR, MODEL_FILE))) fail(`no ${MODEL_FILE} in ${MODELS_DIR} (--models)`);
for (const p of PACKS) if (!existsSync(p)) fail(`pack ${p} not found (--packs)`);

// ------------------------------------------------------------ environment the shims read (before any app import)
const APP_DIR = join(os.tmpdir(), "boar-identity", createHash("sha256").update(ROOT + PACKS.join(",")).digest("hex").slice(0, 12));
rmSync(APP_DIR, { recursive: true, force: true }); // fresh settings, history and eval results every run
mkdirSync(join(APP_DIR, "corpus"), { recursive: true });
process.env.BOAR_APP_DIR = APP_DIR;
process.env.BOAR_EVAL_RAM_BYTES = String(Math.round(Number(get("--ram-gb", "8")) * 1024 ** 3));
process.env.BOAR_EVAL_PLATFORM = get("--platform", "android");
process.env.BOAR_APP_GPU = "1"; // embeddings only (not timed)
globalThis.__DEV__ = false;

// ------------------------------------------------------------ loaders: TypeScript (tsx), native shims, answerService swap
const tsxApi = join(ADAPTER, "node_modules/tsx/dist/esm/api/index.mjs");
if (!existsSync(tsxApi)) fail(`tsx not installed in ${ADAPTER} (pnpm -C ${ADAPTER} install)`);
(await import(pathToFileURL(tsxApi).href)).register();
// The app has no "type": "module": its .ts files load as CommonJS, so tsx's require hook is needed too.
(await import(pathToFileURL(join(ADAPTER, "node_modules/tsx/dist/cjs/api/index.mjs")).href)).register();
const shim = (f) => pathToFileURL(join(ADAPTER, "runner/app-shims", f)).href;
const stubFile = (f) => pathToFileURL(join(HERE, "identity/stubs", f)).href;
const SHIMS = {
  "expo-sqlite": shim("expo-sqlite.mjs"),
  "expo-file-system": shim("expo-file-system.mjs"),
  "expo-file-system/legacy": shim("expo-file-system.mjs"),
  "llama.rn": shim("llama-rn.mjs"),
  "react-native": shim("react-native.mjs"),
  "ram-monitor": shim("ram-monitor.mjs"),
  // Native modules reached through answerEval's imports (bundled-assets, download-wake-lock, ...): loadable, inert.
  "expo-modules-core": stubFile("expo-modules-core.mjs"),
  "expo-sharing": stubFile("expo-sharing.mjs"),
};
const SERVICE = pathToFileURL(join(HERE, "identity/answerService.desktop.mjs")).href;
const SELF = import.meta.url;
registerHooks({
  resolve(spec, ctx, next) {
    if (SHIMS[spec]) return { url: SHIMS[spec], shortCircuit: true };
    if (/(^|\/)routing\/answerService(\.ts)?$/.test(spec) || (spec === "./answerService" && ctx.parentURL?.includes("/src/routing/")))
      return { url: SERVICE, shortCircuit: true };
    try {
      return next(spec, ctx);
    } catch (e) {
      if (/^[./]/.test(spec) || spec.startsWith("data:")) throw e;
      return next(spec, { ...ctx, parentURL: SELF }); // shims' deps (node-llama-cpp) from the app's node_modules
    }
  },
});
const app = (p) => import(pathToFileURL(join(ROOT, p)).href);

// ------------------------------------------------------------ app retrieval: embedding model, bundled corpus, packs
const manifest = await app("src/models/manifest.ts");
const catalog = [...manifest.MODEL_CATALOG, ...(manifest.CORPUS_CATALOG ?? [])];
const link = (src, rel) => {
  const dst = join(APP_DIR, rel);
  mkdirSync(dirname(dst), { recursive: true });
  rmSync(dst, { force: true });
  symlinkSync(src, dst);
};
const emb = catalog.find((m) => m.kind === "embedding" && m.required);
link(join(MODELS_DIR, EMBED_FILE), emb.filename);
for (const id of ["corpus-standard", "corpus-full"]) link(join(ROOT, "assets/corpus", `${id}.json`), catalog.find((m) => m.id === id).filename);
for (const m of ["src/rag/cryptoPack.ts", "src/rag/preparedness.ts"]) await app(m);
for (const p of PACKS) link(p, `corpus/${p.split("/").pop()}`);
const { embeddingEngine } = await app("src/rag/embed.ts");
await embeddingEngine.load(emb.filename);
const { seedKnowledgeBaseIfEmpty } = await app("src/rag/seedCorpus.ts");
await seedKnowledgeBaseIfEmpty();

// ------------------------------------------------------------ the desktop AnswerEngine (node-llama-cpp, fixed seed)
const entry = catalog.find((m) => m.id === MODEL_ID);
if (!entry) fail(`${MODEL_ID} not in the app catalog`);
const { getLlama, LlamaChatSession, LlamaCompletion, resolveChatWrapper } = await import("node-llama-cpp");
const llama = await getLlama({ gpu: GPU ? "auto" : false });
const model = await llama.loadModel({ modelPath: join(MODELS_DIR, MODEL_FILE), gpuLayers: GPU ? "auto" : 0 });
const template = String(model.fileInfo.metadata?.tokenizer?.chat_template ?? "");
const { renderChatML, topProbs } = await import(pathToFileURL(join(ADAPTER, "runner/gate.ts")).href);
const THREADS = Number(get("--threads", "4"));
let abort = null;
let generations = 0;
const engine = {
  async load() {
    return { fit: null, warning: null };
  },
  async stop() {
    abort?.abort();
  },
  // Resident from the start (as the adapter): no cold-load reason code on whichever path runs first.
  getModelInfo: () => ({ filename: entry.filename }),
  hasEmbeddedChatTemplate: () => template.length > 0,
  async estimateFit() {
    return null;
  },
  setAnswerPrefix() {},
  // Route gate: one forward over the gate messages, top-N next-token probabilities (boar-eval runner/gate.ts).
  async nextTokenProbs(messages, opts) {
    if (opts.modelFilename !== entry.filename || !template.includes("<|im_start|>")) return null;
    const tokens = model.tokenize(renderChatML(messages), true);
    const ctx = await model.createContext({ contextSize: Math.max(2048, tokens.length + 16), threads: THREADS, seed: SEED });
    try {
      const out = await ctx.getSequence().controlledEvaluate(
        tokens.map((t, i) => (i === tokens.length - 1 ? [t, { generateNext: { probabilities: true, token: true, options: { temperature: 0 } } }] : t))
      );
      return topProbs(out[tokens.length - 1]?.next?.probabilities ?? new Map(), opts.nProbs, (t) => model.detokenize([t], true));
    } finally {
      await ctx.dispose();
    }
  },
  async generate(o) {
    generations++;
    const ctx = await model.createContext({ contextSize: Math.max(2048, o.nCtx ?? 4096), threads: THREADS, seed: SEED });
    const seq = ctx.getSequence();
    abort = new AbortController();
    const timer = setTimeout(() => abort?.abort(), o.timeoutMs ?? 240_000);
    const start = performance.now();
    let first = null;
    let tokens = 0;
    const sampling = {
      temperature: o.temperature ?? 0.7, topK: 40, topP: 0.95, minP: 0.05, seed: SEED,
      maxTokens: (o.nPredict ?? 512) + (o.enableThinking === false ? 0 : o.thinkingBudget ?? 0),
      signal: abort.signal, stopOnAbortSignal: true,
      onToken: (t) => {
        first ??= performance.now();
        tokens += t.length;
      },
    };
    let text = "";
    try {
      if (template && o.messages) {
        const system = o.messages.find((m) => m.role === "system")?.content ?? "";
        const user = [...o.messages].reverse().find((m) => m.role === "user").content;
        const history = o.messages.filter((m) => m.role !== "system").slice(0, -1)
          .map((m) => (m.role === "user" ? { type: "user", text: m.content } : { type: "model", response: [m.content] }));
        const wrapper = resolveChatWrapper(model, o.enableThinking === false && /enable_thinking/.test(template)
          ? { customWrapperSettings: { qwen: { thoughts: "discourage" }, jinjaTemplate: { additionalRenderParameters: { enable_thinking: false } } } } : {});
        const session = new LlamaChatSession({ contextSequence: seq, systemPrompt: system, ...(wrapper ? { chatWrapper: wrapper } : {}) });
        if (history.length) session.setChatHistory([{ type: "system", text: system }, ...history]);
        text = await session.prompt(user, { ...sampling, onTextChunk: (c) => o.onToken?.(c) });
      } else {
        text = await new LlamaCompletion({ contextSequence: seq }).generateCompletion(o.prompt ?? "", {
          ...sampling, customStopTriggers: o.stop ?? ["\nUser:", "\nQuestion:"], onTextChunk: (c) => o.onToken?.(c),
        });
      }
    } catch (e) {
      if (!abort.signal.aborted) throw e;
    } finally {
      clearTimeout(timer);
      await ctx.dispose();
    }
    const end = performance.now();
    o.onTimings?.({ promptTokens: 0, promptMs: (first ?? end) - start, predictedTokens: tokens, predictedMs: end - (first ?? end), cachedTokens: 0 });
    return text;
  },
};

// ------------------------------------------------------------ the answerer (answerService's deps, desktop engine)
const A = await app("src/routing/answer.ts");
const pure = await app("src/rag/pure.ts");
const Rt = await app("src/rag/retrieve.ts");
const PL = await app("src/rag/ptLexicon.ts");
const PLA = await app("src/rag/ptLexiconAsset.ts");
const LE = await app("src/inference/LlamaEngine.ts");
const S = await app("src/models/settings.ts");
const calls = []; // every answer() call: { query, events, result }
const answerer = A.createAnswerer({
  engine,
  retrieve: (q, k) => Rt.retrieve(q, k),
  knowledgeReady: async () => {},
  englishNames: (q) => PL.englishNamesIn(q, PLA.ptLexicon()),
  getSettings: S.getAnswerSettings,
  listInstalledLlms: async () => [{ id: entry.id, label: entry.label, filename: entry.filename, sizeBytes: entry.sizeBytes, roles: entry.capabilities?.roles ?? [], isDefault: true, answerTier: entry.answerTier }],
  getActiveModelId: () => S.getActiveModelId("llm"),
  runMultipass: async () => {
    throw new Error("multipass is not wired in the identity check");
  },
  assemblePrompt: pure.assemblePrompt,
  assembleChatMessages: pure.assembleChatMessages,
  answerPrefix: pure.answerPromptPrefix,
  now: () => performance.now(),
  contextSize: LE.defaultContextSize,
  deviceRamBytes: () => Number(process.env.BOAR_EVAL_RAM_BYTES),
  getGeoProviders: () => null,
  // No measured speeds and no persisted executions: neither path can change the other's routing inputs.
  getModelSpeeds: async () => new Map(),
  recordExecution: async () => {},
  memoryBytes: () => process.memoryUsage().rss,
});
globalThis.__boarIdentity = {
  answer(req, onEvent, ctx) {
    const call = { query: req.query, events: [], result: null };
    calls.push(call);
    const h = answerer.answer(req, (e) => {
      call.events.push(e);
      onEvent(e);
    }, ctx);
    h.done.then((r) => (call.result = r), () => {});
    return h;
  },
  deepen: answerer.deepen,
  effectiveModel: answerer.effectiveModel,
};

// ------------------------------------------------------------ questions
const bench = readFileSync(QUESTIONS, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l));
const questions = IDS.map((id) => {
  const q = bench.find((b) => b.id === id);
  if (!q) fail(`${id} not in ${QUESTIONS}`);
  return { id: q.id, query: q.question, category: q.category };
});

// ------------------------------------------------------------ path A: the chat (runChatAnswer + the chat's context)
const { runChatAnswer } = await app("src/ui-android/chat/runChatAnswer.ts");
const { loadChatAnswerContext } = await app("src/ui-android/chat/chatContext.ts");
const { answer: serviceAnswer } = await import(SERVICE);
const { answerTextOf } = await app("src/eval/answerEval.pure.ts");
const chat = [];
const t0 = performance.now();
for (const q of questions) {
  const events = [];
  const t = performance.now();
  const ctx = await loadChatAnswerContext([], null); // a new chat: no earlier turns, no summary
  const run = runChatAnswer({ answer: serviceAnswer, request: { query: q.query }, ctx, onEvent: (e) => events.push(e), flushMs: 50 });
  const { result, state } = await run.done;
  chat.push({ id: q.id, result, state, events, ctx });
  console.log(`[chat] ${q.id} ${state.tier} ${state.outcome} ${Math.round(performance.now() - t)} ms`);
  await new Promise((r) => setTimeout(r, 1_500)); // the eval's gap between questions (engine idle work)
}
const chatCalls = calls.splice(0);

// ------------------------------------------------------------ path B: the device eval (answerEval.runAnswerEvaluation)
const { runAnswerEvaluation } = await app("src/eval/answerEval.ts");
const rows = [];
const evalRun = await runAnswerEvaluation({ questions, evalSetVersion: "identity-v0.1", onRow: (r) => {
  rows.push(r);
  console.log(`[eval] ${r.queryId} ${r.tier} ${r.outcome} ${Math.round(r.wallMs)} ms`);
} });
const evalCalls = calls.splice(0);
if (evalCalls.length !== questions.length || chatCalls.length !== questions.length)
  fail(`expected ${questions.length} answer() calls per path, got chat ${chatCalls.length} / eval ${evalCalls.length}`);

// ------------------------------------------------------------ compare
const lastSourcesTitles = (events) => ([...events].reverse().find((e) => e.type === "sources")?.sources ?? []).map((s) => s.title);
const ids = (chunks) => (chunks ?? []).map((c) => c.chunkId);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const FIELDS = ["tier", "outcome", "reasonCodes", "sourceIds", "shownIds", "shownTitles", "cited", "text", "rowAnswer"];
const lastSourcesIds = (events) => ids([...events].reverse().find((e) => e.type === "sources")?.sources);
const report = [];
for (const [i, q] of questions.entries()) {
  const c = chat[i];
  const ev = evalCalls[i];
  const row = rows.find((r) => r.queryId === q.id);
  const timed = (e) => e.map((event) => ({ atMs: 0, event }));
  const pairs = {
    tier: [c.state.tier, row?.tier],
    outcome: [c.result.outcome, ev.result?.outcome],
    reasonCodes: [c.state.receipt?.reasonCodes ?? [], row?.reasonCodes ?? []],
    sourceIds: [ids(c.state.sources), ids(ev.result?.sources)],
    // The sources the engine listed while answering: the chat's bridge (shownSources) vs the eval call's last sources event.
    shownIds: [ids(c.state.shownSources), lastSourcesIds(ev.events)],
    shownTitles: [lastSourcesTitles(c.events), row?.retrievedTitles ?? []],
    cited: [c.state.cited ?? null, ev.result?.cited ?? ev.events.find((e) => e.type === "done")?.cited ?? null],
    text: [c.state.text, ev.result?.text],
    // The eval row's answer text (answerTextOf) built from the chat's own events and result.
    rowAnswer: [answerTextOf(c.result, timed(c.events)), row?.answer],
  };
  const diff = FIELDS.filter((f) => !same(pairs[f][0], pairs[f][1]));
  report.push({ id: q.id, identical: diff.length === 0, diff, ...(diff.length ? { pairs: Object.fromEntries(diff.map((f) => [f, pairs[f]])) } : {}),
    tier: c.state.tier, reasonCodes: c.state.receipt?.reasonCodes ?? [], nSources: c.state.sources.length, textSha: createHash("sha256").update(c.state.text).digest("hex").slice(0, 12) });
}
const n = report.filter((r) => r.identical).length;
const perField = Object.fromEntries(FIELDS.map((f) => [f, report.filter((r) => !r.diff.includes(f)).length]));
const summary = {
  identical: `${n}/${report.length}`, perField, seed: SEED, model: MODEL_ID, generations, gpu: GPU, platform: process.env.BOAR_EVAL_PLATFORM,
  ramGb: Number(get("--ram-gb", "8")), packs: PACKS.map((p) => p.split("/").pop()), evalRows: evalRun.rows.length, minutes: +((performance.now() - t0) / 60000).toFixed(1),
  chatCtx: { systemPromptSha: createHash("sha256").update(chat[0]?.ctx.systemPrompt ?? "").digest("hex").slice(0, 12), maxTokens: chat[0]?.ctx.maxTokens, history: chat[0]?.ctx.history },
};
for (const r of report) {
  console.log(`${r.identical ? "SAME" : "DIFF"} ${r.id} tier=${r.tier} sources=${r.nSources} text=${r.textSha} codes=${r.reasonCodes.join(",")}${r.identical ? "" : ` diff=${r.diff.join(",")}`}`);
  if (!r.identical) for (const [f, [a, b]] of Object.entries(r.pairs)) console.log(`   ${f}: chat=${JSON.stringify(a).slice(0, 300)}\n   ${" ".repeat(f.length)}  eval=${JSON.stringify(b).slice(0, 300)}`);
}
console.log(JSON.stringify(summary));
if (OUT) writeFileSync(OUT, JSON.stringify({ summary, report }, null, 2));
await llama.dispose?.();
process.exit(n === report.length ? 0 : 1);
