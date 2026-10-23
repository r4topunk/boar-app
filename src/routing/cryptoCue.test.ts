import { describe, expect, it } from "vitest";
import { CRYPTO_CUE } from "./answer";

// ENGFIX-SEED-LEX (2026-10-23): the maintainer's 94c830c5 widened his seed-phrase lexicon to hyphenated and Spanish forms.
// Here the lexicon is CRYPTO_CUE (the user's own crypto words that unlock the crypto-pack sources).
describe("CRYPTO_CUE seed-phrase and wallet-backup forms", () => {
  it("catches hyphenated, Portuguese and Spanish seed-phrase and private-key wording", () => {
    for (const q of [
      "How do I store my seed phrase?",
      "How do I store my seed-phrase?",
      "Onde guardo minha frase-semente?",
      "O que é uma frase semente?",
      "Onde guardar a frase de recuperação?",
      "Perdi as palavras de recuperação, e agora?",
      "¿Dónde guardo mi frase semilla?",
      "Perdí mi frase de recuperación",
      "¿Es seguro compartir mi clave privada?",
      "É seguro compartilhar a chave privada?",
      "¿Cómo hago una copia de seguridad de mi billetera?",
      "¿Cómo hago una copia de seguridad de la cartera del móvil?",
      "I lost my recovery phrase",
      "Is a mnemonic phrase the same as a seed?",
      "How do I do a wallet backup?",
    ])
      expect(CRYPTO_CUE.test(q), q).toBe(true);
  });

  it("does not fire on a bare 'frase' or on seeds that are not wallet backups", () => {
    for (const q of [
      "Qual é a frase mais famosa do filme?",
      "Traduza esta frase para o inglês",
      "¿Cuál es la frase correcta en español?",
      "When should I plant tomato seeds?",
      "What does the phrase 'carpe diem' mean?",
      "A mnemonic for the planets",
    ])
      expect(CRYPTO_CUE.test(q), q).toBe(false);
  });
});
