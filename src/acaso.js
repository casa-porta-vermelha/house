// De onde sai a sorte do cofre. Todo número sorteado passa por aqui: palavras, senhas, PINs e as travas do arquivo.
//   1. o sorteio seguro do aparelho (obrigatório: sem ele, nada é gerado);
//   2. o movimento do dedo, do mouse ou das teclas, com a hora exata de cada toque;
//   3. dados de jogar, digitados pela pessoa (opcional).
// Resultado = sorteio do aparelho XOR SHA-256(2, 3 e um contador). O sorteio do aparelho é novo a cada pedido e
// vem depois da mistura, então 2 e 3 só podem somar: nem uma sequência ruim deixa o resultado mais fraco que ele.
import { sha256 } from "@noble/hashes/sha2.js";
import { utf8ToBytes as utf8 } from "@noble/hashes/utils.js";

let mistura = sha256(utf8("cofre-acaso-1")), conta = 0, anterior = null;
const falhou = () => ({ code: "sem-sorte" });
const junta = (...p) => { const o = new Uint8Array(p.reduce((n, x) => n + x.length, 0)); let k = 0; for (const x of p) { o.set(x, k); k += x.length; } return o; };
const numeros = (...n) => new Uint8Array(new Float64Array(n).buffer);
// Guarda só o resumo, nunca o que entrou. O tipo separa uma fonte da outra.
export function juntar(tipo, ...n) { mistura = sha256(junta(mistura, utf8(tipo + ":"), numeros(...n))); }
export const juntarDados = t => { const d = t.replace(/[^1-6]/g, ""); if (d) juntar("dados", d.length, ...[...d].map(Number)); return d.length; };

// Pega 32 bytes do aparelho e para com erro se faltar, vier parado ou repetido. Isso acha defeito grosseiro, não um
// gerador previsível que pareça normal. Contra esse, valem as outras fontes.
function doAparelho() {
  const b = new Uint8Array(32); try { if (globalThis.crypto.getRandomValues(b) !== b) throw 0; } catch { throw falhou(); }
  if (new Set(b).size < 12 || (anterior && b.every((x, i) => x === anterior[i]))) throw falhou();
  anterior = b.slice(); return b;
}
export function bytes(n) {
  const o = new Uint8Array(n);
  for (let i = 0; i < n; i += 32) { const m = sha256(junta(mistura, utf8("saida:"), numeros(++conta))), a = doAparelho(); for (let k = 0; k < 32 && i + k < n; k++) o[i + k] = a[k] ^ m[k]; }
  mistura = sha256(junta(mistura, utf8("gira:"), numeros(conta))); return o;
}
// Um número de 0 a n-1, todos com a mesma chance.
export function sorteio(n) { const lim = Math.floor(2 ** 32 / n) * n; let v; do v = new DataView(bytes(4).buffer).getUint32(0); while (v >= lim); return v % n; }
export const testar = () => { bytes(64); };
