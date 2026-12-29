// Testa o cofre num Chrome de verdade, com um banco de mentira no lugar da nuvem, e confere os arquivos com o KeePassXC.
import { chromium } from "playwright-core";
import http from "node:http"; import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs"; import { execFileSync } from "node:child_process"; import assert from "node:assert";
import { unzipSync } from "fflate";
const out = process.env.SAIDA || "/tmp/cofre-teste"; mkdirSync(out, { recursive: true });
const srv = http.createServer((q, r) => { if (q.url === "/favicon.ico") return r.writeHead(204).end(); const p = "dist" + (q.url === "/" ? "/index.html" : q.url); if (!existsSync(p)) return r.writeHead(404).end(); r.writeHead(200, { "content-type": p.endsWith("js") ? "text/javascript" : "text/html" }).end(readFileSync(p)); }).listen(0);
const base = "http://localhost:" + srv.address().port;
const banco = new Map(), baixados = []; let trava = null, cair = false;
const op = (o, p, d) => { if (cair && o !== "get") throw new Error("caiu");
  if (o === "get") return banco.has(p) ? JSON.parse(banco.get(p)) : null; if (o === "set") { const s = JSON.stringify(d); assert(s.length <= 256 * 1024, "documento grande demais"); banco.set(p, s); } if (o === "delete") banco.delete(p);
  if (o === "acquire") { if (trava && trava.h !== d.holder && trava.t > Date.now()) return { acquired: false }; trava = { h: d.holder, t: Date.now() + 3000 }; return { acquired: true }; } return null; };
const br = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const erros = [];
async function aparelho(vp = { width: 390, height: 844 }, tema = "light") {
  const c = await br.newContext({ viewport: vp, colorScheme: tema, permissions: ["clipboard-read", "clipboard-write"] }), p = await c.newPage(); p.setDefaultTimeout(8000);
  p.on("pageerror", e => erros.push(e.message)); p.on("console", m => m.type() === "error" && erros.push(m.text()));
  p.on("request", r => { if (!r.url().startsWith(base) && !/^(data|blob):/.test(r.url())) erros.push("pediu " + r.url()); });
  await p.exposeFunction("__op", op); await p.exposeFunction("__dl", (n, b) => baixados.push([n, Buffer.from(b, "base64")]));
  await p.addInitScript(() => { const doc = path => ({ get: async () => { const d = await __op("get", path); return { exists: !!d, data: () => d, metadata: { fromCache: false } }; }, set: d => __op("set", path, d), delete: () => __op("delete", path), acquire: o => __op("acquire", path, o) });
    window.claude = { use: async n => n === "db" ? { doc } : n === "downloads" ? { save: async ({ filename, data }) => { let s = ""; for (const x of new Uint8Array(data.buffer ? data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) : data)) s += String.fromCharCode(x); await __dl(filename, btoa(s)); return { status: "saved" }; } } : null }; });
  await p.goto(base); return p;
}
const salvo = p => p.waitForFunction(() => /^Salvo às/.test(document.getElementById("estado").textContent), null, { timeout: 60000 });
const abrir = async (p, s) => { await p.fill("#senha", s); await p.click("#passo form .b.sun"); await p.waitForSelector("#dentro:not([hidden])", { timeout: 30000 }); };
const semLargura = async (p, n) => assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "passa da largura: " + n);
process.on("uncaughtException", e => { console.log("FALHOU", e.message.slice(0, 600), "\n", (e.stack.match(/navegador.mjs:\d+:\d+/) || [])[0], erros); process.exit(1); });
const ok = m => console.log("ok  " + m);
const SENHA = "Bigode azul come pão às 7 da manhã";
const xc = (args, s) => execFileSync("keepassxc-cli", args, { input: s + "\n", encoding: "utf8", stdio: ["pipe", "pipe", "ignore"] });

const A = await aparelho(); await A.screenshot({ path: out + "/1-porta.png" }); await semLargura(A, "porta");
await A.click("text=Criar cofre"); await A.fill("#s1", "curta"); await A.fill("#s2", "curta"); await A.click("#passo form .b.sun"); await A.waitForFunction(() => /14 caracteres/.test(document.querySelector("#passo .erro").textContent)); ok("recusa senha fraca");
await A.screenshot({ path: out + "/2-criar.png" });
await A.fill("#s1", SENHA); await A.fill("#s2", SENHA); await A.click("#passo form .b.sun"); await A.waitForSelector("#dentro:not([hidden])", { timeout: 30000 }); await salvo(A); ok("cria e salva");
await A.click("text=Encher com exemplos"); await A.waitForFunction(() => document.querySelectorAll(".item").length === 3); await salvo(A); await A.waitForTimeout(1500); await salvo(A); await semLargura(A, "lista");
await A.screenshot({ path: out + "/3-lista.png", fullPage: true });

// texto para IA: fixo, curto e sem nada do cofre
await A.click("#ia"); const ia = await A.inputValue("#iatexto"); assert(ia.length > 500 && ia.length <= 1500, "texto de " + ia.length); assert(!/Loja|Bigode|https?:/.test(ia)); assert(/não me peça minhas palavras/.test(ia) && /Não passou por auditoria/.test(ia));
await A.click("text=Copiar texto"); await A.waitForFunction(() => /^Copiado/.test(document.getElementById("iaaviso").textContent)); assert.equal((await A.evaluate(() => navigator.clipboard.readText())).replace(/\r/g, ""), ia);
for (const width of [320, 390, 820, 1440, 1920]) { await A.setViewportSize({ width, height: 700 }); await semLargura(A, "IA " + width); await A.locator("dialog >> text=Fechar").scrollIntoViewIfNeeded(); }
await A.setViewportSize({ width: 390, height: 844 }); await A.evaluate(() => Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: () => Promise.reject(new Error("não")) } })); await A.click("text=Copiar texto");
await A.waitForFunction(() => /já está marcado/.test(document.getElementById("iaaviso").textContent)); assert(await A.evaluate(() => { const t = document.getElementById("iatexto"); return t.selectionEnd - t.selectionStart === t.value.length; })); await A.evaluate(() => { delete navigator.clipboard; }); await A.click("dialog >> text=Fechar"); ok("texto para IA: cabe no limite, copia igual e não leva nada do cofre");

// arquivo grande e com nome estranho, anotação hostil
const jks = Buffer.alloc(3e6); for (let i = 0; i < jks.length; i++) jks[i] = (i * 7919 + (i >> 8) * 31) & 255;
await A.click("[data-novo=arquivo]"); await A.fill("#ft", "<img src=x onerror=alert(1)>"); await A.setInputFiles("#ff", [{ name: "caixa.jks", mimeType: "application/octet-stream", buffer: jks }]); await A.fill("#fn", "linha 1\nlinha <b>2</b> çãé & \"x\""); await A.screenshot({ path: out + "/4-arquivo.png" }); await A.click("dialog .btns .b"); await A.waitForFunction(() => document.querySelectorAll(".item").length === 4); await A.waitForFunction(() => /Trancando/.test(document.getElementById("estado").textContent)); await salvo(A); assert.equal(await A.locator("#lista img").count(), 0); ok("arquivo de 3 MB salvo em partes, texto hostil fica texto");
// frase de carteira
await A.click("[data-novo=nota]"); await A.fill("#ft", "carteira"); await A.fill("#fn", "abandon ability able about above absent absorb abstract absurd abuse access accident"); await A.click("dialog .btns .b"); await A.waitForFunction(() => /frase de recuperação/.test(document.querySelector("dialog .erro").textContent)); await A.click("text=Cancelar"); ok("recusa frase de carteira");
// nada legível no banco
const tudo = [...banco.values()].join(""); for (const s of ["Bigode", "Loja", "caixa.jks", Buffer.from("Bigode").toString("base64").slice(0, 7)]) assert(!tudo.includes(s), "vazou " + s); ok("o banco só tem o arquivo trancado");

// cópia e KeePassXC
await A.click("#copia"); await A.waitForFunction(() => /Cópia trancada pronta/.test(document.getElementById("toast").textContent), null, { timeout: 30000 });
const [zn, zb] = baixados.pop(); assert(/\.zip$/.test(zn)); const z = unzipSync(zb), kn = Object.keys(z)[0]; assert(/\.kdbx$/.test(kn)); writeFileSync(out + "/copia.kdbx", z[kn]); writeFileSync(out + "/copia.zip", zb);
const lista = xc(["ls", out + "/copia.kdbx"], SENHA); assert(/Loja de mentira/.test(lista), lista);
xc(["attachment-export", out + "/copia.kdbx", "<img src=x onerror=alert(1)>", "caixa.jks", out + "/volta.jks"], SENHA); assert(readFileSync(out + "/volta.jks").equals(jks)); const info = xc(["db-info", out + "/copia.kdbx"], SENHA); assert(/Argon2id/.test(info), info); ok("KeePassXC abre a cópia e o arquivo volta idêntico");
// KeePassXC grava, o cofre abre
execFileSync("cp", [out + "/copia.kdbx", out + "/xc.kdbx"]); execFileSync("keepassxc-cli", ["add", "-u", "maria", "-p", out + "/xc.kdbx", "Feito no KeePassXC"], { input: SENHA + "\nsenha-do-xc\n", stdio: ["pipe", "ignore", "ignore"] });
const antes = new Map(banco); banco.clear(); const C = await aparelho({ width: 1280, height: 860 }, "dark"); await C.screenshot({ path: out + "/5-porta-escura.png" }); await C.click("text=Já tenho um arquivo"); await C.setInputFiles("#arq", out + "/xc.kdbx"); await C.fill("#senha", SENHA); await C.click("#passo form .b.sun"); await C.waitForSelector("#dentro:not([hidden])", { timeout: 30000 }); await salvo(C); await C.click("text=Feito no KeePassXC"); await C.click("dialog >> text=Mostrar"); assert(/senha-do-xc/.test(await C.textContent("dialog"))); await C.screenshot({ path: out + "/6-ver-escuro.png" }); await C.click("text=Fechar"); ok("abre arquivo gravado pelo KeePassXC");
// arquivo cortado ou alterado
const bom = readFileSync(out + "/copia.kdbx"); for (const [n, m] of [["cortado", bom.subarray(0, bom.length - 36)], ["cortado com final falso", Buffer.concat([bom.subarray(0, bom.length - 36), Buffer.alloc(36)])], ["alterado", Buffer.from(bom).fill(bom[5000] ^ 1, 5000, 5001)]]) { await C.click("#trancar"); await C.waitForSelector("#porta:not([hidden]) #senha"); banco.clear(); await C.reload(); await C.click("text=Já tenho um arquivo"); await C.setInputFiles("#arq", { name: "a.kdbx", mimeType: "x/y", buffer: m }); await C.fill("#senha", SENHA); await C.click("#passo form .b.sun"); await C.waitForFunction(() => /incompleto|alterado/.test(document.querySelector("#passo .erro")?.textContent)); ok("recusa arquivo " + n); await C.setInputFiles("#arq", { name: "a.kdbx", mimeType: "x/y", buffer: bom }); await C.click("#passo form .b.sun"); await C.waitForSelector("#dentro:not([hidden])", { timeout: 30000 }); await salvo(C); }
await C.context().close(); banco.clear(); antes.forEach((v, k) => banco.set(k, v));

// segundo aparelho, conflito, senha errada
const B = await aparelho(); await B.waitForSelector("#senha"); await B.fill("#senha", "errada errada errada"); await B.click("#passo form .b.sun"); await B.waitForFunction(() => /não abriu/.test(document.querySelector("#passo .erro").textContent)); ok("recusa senha errada"); await abrir(B, SENHA); await B.waitForFunction(() => document.querySelectorAll(".item").length === 4);
const guardarNota = async (p, n) => { await p.click("[data-novo=nota]"); await p.fill("#ft", n); await p.click("dialog .btns .b"); await p.waitForFunction(() => !document.querySelector("dialog").open); await p.waitForTimeout(300); await salvo(p); };
await guardarNota(B, "Do aparelho B"); await guardarNota(A, "Do aparelho A"); assert(await A.locator("text=Do aparelho B").count()); ok("junta mudanças de dois aparelhos");
// queda de rede
cair = true; await A.click("[data-novo=nota]"); await A.fill("#ft", "Durante a queda"); await A.click("dialog .btns .b"); await A.waitForSelector("#aviso:not([hidden])", { timeout: 30000 }); await A.screenshot({ path: out + "/7-queda.png" }); cair = false; await A.click("#denovo"); await salvo(A); assert(await A.locator("#aviso").isHidden()); ok("avisa a queda e salva depois");
// mudar, lixeira, trazer de volta
await A.click(".item:has-text('Loja de mentira')"); await A.screenshot({ path: out + "/8-ver.png" }); await A.click("dialog >> text=Copiar >> nth=1"); assert.equal((await A.evaluate(() => navigator.clipboard.readText())).length, 20); await A.click("dialog >> text=Jogar fora"); await A.waitForFunction(() => ![...document.querySelectorAll(".item")].some(x => /Loja/.test(x.textContent))); await salvo(A); await A.click("#lixeira"); await A.click("text=Trazer de volta"); await A.click("dialog >> text=Fechar"); assert.equal(await A.locator(".item:has-text('Loja de mentira')").count(), 1); await A.waitForTimeout(500); await salvo(A); ok("copia, joga fora e traz de volta");
// troca de senha
const NOVA = "sete gatos pretos dormem no telhado 42"; await A.click("#trocar"); await A.fill("#s0", SENHA); await A.fill("#s1", NOVA); await A.fill("#s2", NOVA); await A.click("dialog .btns .b"); await A.waitForFunction(() => /Senha trocada/.test(document.getElementById("toast").textContent), null, { timeout: 30000 });
const at = JSON.parse(banco.get("cofre/atual")); assert.equal(at.antigas.length, 0); assert.equal([...banco.keys()].filter(k => k.startsWith("partes/")).length, at.partes); ok("troca a senha e apaga versões antigas, sem sobras");
await A.click("#trancar"); await A.waitForSelector("#senha"); assert.equal(await A.locator(".item").count(), 0); await abrir(A, NOVA); assert.equal(await A.locator(".item").count() > 0 || await A.waitForSelector(".item") != null, true); ok("tranca e abre com a senha nova");
// trancar sozinho
await A.evaluate(() => { const r = Date.now; Date.now = () => r() + (document.hidden ? 0 : 3 * 60e3); Object.defineProperty(document, "hidden", { value: true, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); Object.defineProperty(document, "hidden", { value: false, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); }); await A.waitForSelector("#senha"); ok("tranca sozinho depois de sair");

// versão de um arquivo só
const oc = await br.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true }), O = await oc.newPage(); O.on("pageerror", e => erros.push("offline: " + e.message)); O.on("console", m => m.type() === "error" && erros.push("offline: " + m.text()));
await O.goto("file://" + process.cwd() + "/dist/cofre-offline.html"); await O.click("text=Já tenho um arquivo"); await O.setInputFiles("#arq", out + "/copia.zip"); await O.fill("#senha", SENHA); await O.click("#passo form .b.sun"); await O.waitForSelector("#dentro:not([hidden])", { timeout: 30000 }); await O.waitForSelector(".item"); const [d] = await Promise.all([O.waitForEvent("download"), O.click("#copia")]); await d.saveAs(out + "/offline.kdbx"); assert(/Loja/.test(xc(["ls", out + "/offline.kdbx"], SENHA))); ok("versão offline abre a cópia .zip e salva .kdbx");
assert.deepEqual(erros, []); ok("nenhum erro na página e nenhum pedido para fora");
await br.close(); srv.close();
