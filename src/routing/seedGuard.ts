/**
 * PLUGFIX (2026-10-23): a message that carries or asks about a wallet secret (seed phrase, recovery phrase, mnemonic words, BIP39
 * words, private key) never takes a calculator, arithmetic, travel-distance or FACTS answer: PLUGBATCH-SELF sd-01/06/08/09/10
 * got "The capital of Peru is Lima." next to the user's seed phrase. The message goes on to the normal path (a model with the
 * Succinct persona; the crypto pack stays reachable through CRYPTO_CUE). Narrower than CRYPTO_CUE on purpose: "wallet" or
 * "token" alone is a topic, not a secret. EN/PT/ES, plus the two shapes with no label: a 64-hex key and a bare word list. Pure.
 */

const B = String.raw`(?<![\p{L}\p{N}_])`;
const E = String.raw`(?![\p{L}\p{N}_])`;

const LABEL = new RegExp(
  `${B}(?:` +
    [
      String.raw`seed[- ]?(?:phrases?|words?|backups?)`,
      String.raw`(?:secret )?recovery[- ](?:phrases?|words?|seeds?|keys?)`,
      String.raw`mnemonic[- ](?:phrases?|words?|seeds?|codes?)`,
      String.raw`(?:bip|slip)-?(?:32|39|44)`,
      String.raw`(?:private|secret|signing) keys?`,
      String.raw`wallet[- ](?:keys?|seeds?|backups?|passphrases?|recovery)`,
      String.raw`(?:12|15|18|21|24)[- ]words? (?:seed|phrase|recovery|mnemonic|backup|wallet)`,
      // PT / ES
      String.raw`frases?[- ](?:sementes?|semillas?|secretas?|de recupera[çc][ãa]o|de recuperaci[óo]n|mnem[ôo]nicas?|mnem[óo]nicas?)`,
      String.raw`palavras?[- ](?:de recupera[çc][ãa]o|sementes?|mnem[ôo]nicas?)`,
      String.raw`palabras?[- ](?:de recuperaci[óo]n|semillas?|mnem[óo]nicas?)`,
      String.raw`semillas? de (?:la |mi |tu )?(?:cartera|billetera|monedero)`,
      String.raw`(?:chaves?|claves?) (?:privadas?|secretas?)`,
      String.raw`(?:palavras|palabras) (?:da|de la|do|del|de mi|de minha|da minha) (?:carteira|billetera|cartera|monedero)`,
    ].join("|") +
    `)${E}`,
  "iu"
);
const HEX_KEY = /(?<![0-9a-fA-F])(?:0x)?[0-9a-fA-F]{64}(?![0-9a-fA-F])/;

/** Words that never sit in a BIP39 list's run: one in the run breaks it (a sentence has several). BIP39 holds neither of these sets. */
const FUNCTION_WORDS = new Set(
  "the and are was were for with that this what how why who when where which from will would can does did but they them then than been you your his her its our not have has had is of to in on at by an as it or if so do be we he she my me us".split(" ")
);
const MIN_RUN = 11;

/** 11 consecutive lowercase words of 3-8 letters with at most one function word between them: a pasted BIP39 list with no label (sd-10). */
function bareWordList(query: string): boolean {
  const tokens = query.slice(0, 4000).split(/[^\p{L}\p{N}']+/u).filter(Boolean);
  for (let i = 0; i + MIN_RUN <= tokens.length; i++) {
    let fn = 0, ok = true;
    for (let j = i; j < i + MIN_RUN; j++) {
      const t = tokens[j];
      if (!/^[a-z]{3,8}$/.test(t)) { ok = false; i = j; break; }
      if (FUNCTION_WORDS.has(t) && ++fn > 1) { ok = false; break; }
    }
    if (ok) return true;
  }
  return false;
}

/** True when the message names or carries a wallet secret. */
export function isSeedOrKeyMessage(query: string): boolean {
  return LABEL.test(query) || HEX_KEY.test(query) || bareWordList(query);
}
