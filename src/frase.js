// As palavras do cofre: 12, sorteadas da lista BIP39 em português, com conferência de erro de digitação.
// Elas são a senha do arquivo .kdbx. Delas também sai, por HKDF e sem volta, o código do cofre na rede.
import { entropyToMnemonic, validateMnemonic } from "@scure/bip39";
import { wordlist as pt } from "@scure/bip39/wordlists/portuguese.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { utf8ToBytes as utf8 } from "@noble/hashes/utils.js";
import { codigoDeBytes } from "./rede.js";
import { bytes } from "./acaso.js";

export const sortear = () => entropyToMnemonic(bytes(16), pt).normalize("NFC");
const limpa = s => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const lista = pt.map(w => w.normalize("NFC")), simples = lista.map(limpa);
// Devolve { frase } na forma exata que abre o arquivo, ou { m } com o que está errado. Aceita só o começo de cada palavra.
export function ler(t) {
  const w = limpa(t).split(/[^a-z]+/).filter(Boolean); if (w.length !== 12) return { m: `São 12 palavras. Contei ${w.length}.` };
  const r = [];
  for (const [n, x] of w.entries()) {
    let i = simples.indexOf(x); if (i < 0 && x.length >= 4) { const c = simples.flatMap((s, k) => s.startsWith(x) ? [k] : []); if (c.length === 1) i = c[0]; }
    if (i < 0) return { m: `Não conheço a palavra ${n + 1}: “${x}”. Confira no papel.` }; r.push(lista[i]);
  }
  const frase = r.join(" "); return validateMnemonic(frase, pt) ? { frase } : { m: "As palavras existem, mas não combinam. Confira a ordem no papel." };
}
export const codigoDe = frase => codigoDeBytes(hkdf(sha256, utf8(frase), utf8("cofre-palavras-1"), utf8("codigo"), 16));
