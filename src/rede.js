// Cópia trancada em servidores públicos (Nostr). Eles veem só blocos cifrados e um endereço sorteado.
// O arquivo do cofre já sai trancado pela senha. Aqui ele ganha uma segunda tranca, feita do código do cofre,
// que é sorteado (128 bits). Assim, nem uma senha fraca deixa alguém testar senhas na cópia pública.
import { schnorr } from "@noble/curves/secp256k1.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex as hex, utf8ToBytes as utf8 } from "@noble/hashes/utils.js";
import { RELAYS } from "./config.js";

export const MAX_REDE = 300 * 1024, PARTE = 30000, KIND = 30078;
const LETRAS = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

// ---- Código do cofre: 26 letras com o segredo e 2 para pegar erro de digitação ----
function paraTexto(b) { let n = 0, v = 0, s = ""; for (const x of b) { v = (v << 8) | x; n += 8; while (n >= 5) { s += LETRAS[(v >>> (n - 5)) & 31]; n -= 5; } v &= (1 << n) - 1; } if (n) s += LETRAS[(v << (5 - n)) & 31]; return s; }
const prova = b => { const h = sha256(new Uint8Array([...utf8("cofre-codigo"), ...b])); return LETRAS[h[0] & 31] + LETRAS[h[1] & 31]; };
export const novoCodigo = () => { const b = crypto.getRandomValues(new Uint8Array(16)); return (paraTexto(b) + prova(b)).match(/.{4}/g).join("-"); };
export function lerCodigo(t) {
  const s = t.toUpperCase().replace(/O/g, "0").replace(/[IL]/g, "1").replace(/[^0-9A-Z]/g, ""); if (s.length !== 28) return null;
  const b = new Uint8Array(16); let v = 0, n = 0, i = 0;
  for (const c of s.slice(0, 26)) { const k = LETRAS.indexOf(c); if (k < 0) return null; v = (v << 5) | k; n += 5; if (n >= 8) { if (i < 16) b[i++] = (v >>> (n - 8)) & 255; n -= 8; } v &= (1 << n) - 1; }
  return paraTexto(b) + prova(b) === s ? s.match(/.{4}/g).join("-") : null;
}
const bytesDoCodigo = c => { const s = c.replace(/-/g, "").slice(0, 26), b = new Uint8Array(16); let v = 0, n = 0, i = 0; for (const x of s) { v = (v << 5) | LETRAS.indexOf(x); n += 5; if (n >= 8) { if (i < 16) b[i++] = (v >>> (n - 8)) & 255; n -= 8; } v &= (1 << n) - 1; } return b; };

// ---- Conversa com um servidor ----
function sessao(url, { assinar, ms, aoAbrir, aoReceber }) {
  return new Promise(resolve => {
    let ws, fim = false, desafio = null, idAuth = null, esperando = false;
    const acabar = ok => { if (fim) return; fim = true; clearTimeout(t); try { ws.close(); } catch {} resolve(ok); };
    const t = setTimeout(() => acabar(false), ms), enviar = m => { try { ws.send(JSON.stringify(m)); } catch { acabar(false); } };
    const identificar = () => { if (!desafio || idAuth) return false; const e = assinar(22242, [["relay", url], ["challenge", desafio]], ""); idAuth = e.id; esperando = true; enviar(["AUTH", e]); return true; };
    try { ws = new WebSocket(url); } catch { return acabar(false); }
    ws.onopen = () => aoAbrir(enviar); ws.onerror = ws.onclose = () => acabar(false);
    ws.onmessage = x => {
      let m; try { m = JSON.parse(x.data); } catch { return; } if (!Array.isArray(m)) return;
      if (m[0] === "AUTH") { desafio = String(m[1]); return; }
      if (m[0] === "OK" && idAuth && m[1] === idAuth) { esperando = false; m[2] ? aoAbrir(enviar) : acabar(false); return; }
      if (((m[0] === "CLOSED" && /auth-required/.test(m[2])) || (m[0] === "OK" && !m[2] && /auth-required/.test(m[3]))) && (esperando || identificar())) return;
      const r = aoReceber(m, enviar); if (r !== undefined) acabar(r);
    };
  });
}

export class Rede {
  constructor(codigo, relays = globalThis.COFRE_RELAYS || RELAYS) {
    this.relays = relays; const k = (nome, n = 32) => hkdf(sha256, bytesDoCodigo(codigo), utf8("cofre-rede-1"), utf8(nome), n);
    this.sk = k("assinatura"); this.pub = hex(schnorr.getPublicKey(this.sk)); this.nomes = k("nomes");
    this.aes = crypto.subtle.importKey("raw", k("tranca"), "AES-GCM", false, ["encrypt", "decrypt"]); this.grupo = this.nome("indices");
  }
  nome(s) { return hex(hmac(sha256, this.nomes, utf8(s))).slice(0, 32); }
  assinar(kind, tags, content, quando) {
    const created_at = quando || Math.floor(Date.now() / 1000), id = sha256(utf8(JSON.stringify([0, this.pub, created_at, kind, tags, content])));
    return { id: hex(id), pubkey: this.pub, created_at, kind, tags, content, sig: hex(schnorr.sign(id, this.sk)) };
  }
  async trancar(d, u) { const iv = crypto.getRandomValues(new Uint8Array(12)), c = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: utf8(d) }, await this.aes, u)), o = new Uint8Array(12 + c.length); o.set(iv); o.set(c, 12); let s = ""; for (let i = 0; i < o.length; i += 32768) s += String.fromCharCode(...o.subarray(i, i + 32768)); return btoa(s); }
  async abrir(d, t) { const b = atob(t), u = Uint8Array.from(b, c => c.charCodeAt(0)); return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: u.subarray(0, 12), additionalData: utf8(d) }, await this.aes, u.subarray(12))); }

  // Cada aparelho tem seus próprios documentos e alterna entre dois lugares. Um aparelho nunca apaga o que outro
  // publicou, e a versão anterior continua inteira até o índice novo chegar.
  async publicar(u, info, eu, lado, minimo) {
    const n = Math.ceil(u.length / PARTE), quando = Math.max(Math.floor(Date.now() / 1000), minimo + 1), partes = [];
    for (let i = 0; i < n; i++) { const d = this.nome(`parte/${eu}/${lado}/${i}`); partes.push(this.assinar(KIND, [["d", d]], await this.trancar(d, u.subarray(i * PARTE, (i + 1) * PARTE)), quando)); }
    const di = this.nome("indice/" + eu), indice = this.assinar(KIND, [["d", di], ["t", this.grupo]], await this.trancar(di, utf8(JSON.stringify({ ...info, eu, lado, partes: n, bytes: u.length }))), quando);
    const r = await Promise.all(this.relays.map(url => {
      const fila = [...partes, indice]; let i = 0;
      return sessao(url, { assinar: this.assinar.bind(this), ms: 15000 + n * 2000, aoAbrir: enviar => enviar(["EVENT", fila[i]]),
        aoReceber: (m, enviar) => { if (m[0] !== "OK" || m[1] !== fila[i].id) return; if (!m[2] && !/^duplicate/.test(m[3] || "")) return false; if (++i === fila.length) return true; enviar(["EVENT", fila[i]]); } });
    }));
    return { guardaram: r.filter(Boolean).length, quando };
  }
  buscar(filtro, vale) {
    return Promise.all(this.relays.map(async url => { const achados = []; const ok = await sessao(url, { assinar: this.assinar.bind(this), ms: 10000, aoAbrir: e => e(["REQ", "a", { kinds: [KIND], authors: [this.pub], ...filtro }]),
      aoReceber: m => { if (m[0] === "EVENT" && m[1] === "a" && achados.length < 200 && m[2]?.pubkey === this.pub && typeof m[2].content === "string" && m[2].content.length < 200000) achados.push(m[2]); return m[0] === "EOSE" ? true : m[0] === "CLOSED" ? false : undefined; } }); return { ok, achados: achados.filter(vale || (() => true)) }; }));
  }
  // A versão mais nova de cada aparelho. Só vale o que abre com o código: a tranca é a prova de quem escreveu.
  async indices() {
    const r = await this.buscar({ "#t": [this.grupo] }), por = new Map();
    for (const e of r.flatMap(x => x.achados)) { const d = e.tags?.find?.(t => t[0] === "d")?.[1]; if (typeof d !== "string") continue;
      try { const i = JSON.parse(new TextDecoder().decode(await this.abrir(d, e.content))); if (d !== this.nome("indice/" + i.eu) || !(i.partes > 0 && i.partes <= MAX_REDE / PARTE + 1)) continue; i.quando = e.created_at; if (!por.has(i.eu) || por.get(i.eu).em < i.em) por.set(i.eu, i); } catch {} }
    return { responderam: r.filter(x => x.ok).length, lista: [...por.values()] };
  }
  async baixar(i) {
    const ds = Array.from({ length: i.partes }, (_, n) => this.nome(`parte/${i.eu}/${i.lado}/${n}`)), r = await this.buscar({ "#d": ds });
    // Tenta juntar primeiro com os blocos da mesma publicação, venham de que servidor vierem.
    const p = []; for (const d of ds) { const c = r.flatMap(x => x.achados).filter(e => e.tags?.some?.(t => t[0] === "d" && t[1] === d) && e.created_at === i.quando); let u = null; for (const e of c) try { u = await this.abrir(d, e.content); break; } catch {} if (!u) return null; p.push(u); }
    const o = new Uint8Array(p.reduce((n, x) => n + x.length, 0)); let k = 0; for (const x of p) { o.set(x, k); k += x.length; }
    return hex(sha256(o)) === i.sha ? o : null;
  }
}
