// Tudo o que vem de fora entra por aqui e sai num arquivo só, sem buscar nada na internet.
import * as K from "kdbxweb/lib/index.ts";
import { argon2id, argon2d } from "hash-wasm";
import { zipSync, unzipSync, strToU8, strFromU8 } from "fflate";
import { wordlist as pt } from "@scure/bip39/wordlists/portuguese.js";
import { wordlist as en } from "@scure/bip39/wordlists/english.js";

// Um arquivo malicioso não pode pedir memória ou voltas sem limite.
const MAX_KIB = 1024 * 1024, MAX_VOLTAS = 100;
K.CryptoEngine.setArgon2Impl(async (password, salt, memory, iterations, length, parallelism, type, version) => {
  if (version !== 0x13) throw new K.KdbxError(K.Consts.ErrorCodes.Unsupported, "argon2 v1.0");
  if (memory > MAX_KIB || iterations > MAX_VOLTAS || parallelism > 64) throw new K.KdbxError(K.Consts.ErrorCodes.Unsupported, "argon2 acima do limite");
  const f = type === K.CryptoEngine.Argon2TypeArgon2id ? argon2id : argon2d;
  const out = await f({ password: new Uint8Array(password), salt: new Uint8Array(salt), memorySize: memory, iterations, parallelism, hashLength: length, outputType: "binary" });
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
});

import * as rede from "./rede.js";
import * as frase from "./frase.js";
import * as digital from "./digital.js";
import * as acaso from "./acaso.js";
globalThis.CofreLib = { rede, frase, digital, acaso, K, zipSync, unzipSync, strToU8, strFromU8, palavras: { pt, en } };
