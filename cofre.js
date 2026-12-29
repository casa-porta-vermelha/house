"use strict";
{
const { rede: R, frase: F, digital: D, acaso: A, K, zipSync, unzipSync, strToU8, palavras } = CofreLib;
let casa = null; // o endereço próprio (casa.js). No claude.ai e na versão de arquivo, fica vazio.
const { sorteio } = A, MB = 1024 * 1024;
const MAX_ARQUIVO = 10 * MB, MAX_COFRE = 14 * MB, PARTE = 180000, GUARDAR = 3;
const OCIOSO = 5 * 60e3, ESCONDIDO = 2 * 60e3, LIMPAR = 30e3;
// Força da trava: 64 MB de memória e 4 voltas de Argon2id. O padrão da biblioteca (1 MB, 2 voltas) é fraco.
const KDF = { M: 64 * MB, I: 4, P: 2 };

const $ = i => document.getElementById(i);
// Monta elementos sempre com texto, nunca com HTML vindo do cofre.
function h(tag, props, ...filhos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) if (v != null) { if (k.startsWith("on")) e.addEventListener(k.slice(2), v); else if (k in e && k !== "list") e[k] = v; else e.setAttribute(k, v); }
  e.append(...filhos.flat(4).filter(f => f != null && f !== false)); return e;
}
let tt; function toast(t) { const e = $("toast"); try { e.hidePopover(); } catch {} e.textContent = t; try { e.showPopover(); } catch {} clearTimeout(tt); tt = setTimeout(() => { try { e.hidePopover(); } catch {} }, 6000); }
const tela = () => new Promise(r => setTimeout(() => requestAnimationFrame(() => setTimeout(r)), 0)); // deixa o aviso aparecer antes da conta pesada
const tam = n => n < 1024 ? n + " B" : n < MB ? Math.round(n / 1024) + " KB" : (n / MB).toFixed(1).replace(".", ",") + " MB";
const quando = d => new Date(d).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const bytesDe = s => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
const base64 = u => { let s = ""; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); };
const sha = async u => [...new Uint8Array(await crypto.subtle.digest("SHA-256", u))].map(x => x.toString(16).padStart(2, "0")).join("");

// ---- Onde o arquivo trancado fica guardado ----
// Na nuvem: pedaços do arquivo já criptografado + um índice que só muda depois que todos os pedaços chegaram.
const eu = "t" + [...(() => { try { return A.bytes(8); } catch { return [0]; } })()].map(x => x.toString(16).padStart(2, "0")).join("");
class Nuvem {
  constructor(db) { this.db = db; this.nome = "nuvem"; }
  async indice() {
    const s = await this.db.doc("cofre/atual").get();
    if (s.metadata?.fromCache) throw { code: "sem-rede" };
    return s.exists ? s.data() : null;
  }
  async baixar(v) {
    const p = [];
    for (let i = 0; i < v.partes; i++) { const s = await this.db.doc("partes/" + v.id + "-" + i).get(); if (!s.exists) throw { code: "falta-parte" }; p.push(bytesDe(s.data().d)); }
    const u = new Uint8Array(p.reduce((n, x) => n + x.length, 0)); let o = 0; for (const x of p) { u.set(x, o); o += x.length; }
    if (await sha(u) !== v.sha) throw { code: "estragado" };
    return u;
  }
  async travar() {
    for (let i = 0; i < 12; i++) { const r = await this.db.doc("cofre/trava").acquire({ holder: eu, ttlMs: 20000 }); if (r.acquired) return; await new Promise(r => setTimeout(r, 2500)); }
    throw { code: "ocupado" };
  }
  // esperado: o id da versão que este aparelho abriu. Se outro aparelho salvou depois, avisa em vez de apagar.
  async salvar(u, esperado, semAntigas) {
    await this.travar();
    const atual = await this.indice();
    if ((atual?.id || null) !== esperado) throw { code: "mudou", atual };
    const id = "v" + Date.now().toString(36) + eu.slice(1, 7), n = Math.ceil(u.length / PARTE);
    for (let i = 0; i < n; i++) {
      if (i && i % 8 === 0) await this.travar();
      await this.db.doc("partes/" + id + "-" + i).set({ d: base64(u.subarray(i * PARTE, (i + 1) * PARTE)) });
    }
    await this.travar();
    const agora = await this.indice(); if ((agora?.id || null) !== esperado) throw { code: "mudou", atual: agora };
    const { antigas = [], ...ant } = atual || {}, todas = atual ? [ant, ...antigas] : [];
    const ficam = semAntigas ? [] : todas.slice(0, GUARDAR), saem = todas.slice(ficam.length);
    await this.db.doc("cofre/atual").set({ id, partes: n, bytes: u.length, sha: await sha(u), em: new Date().toISOString(), antigas: ficam });
    for (const v of saem) for (let i = 0; i < v.partes; i++) try { await this.db.doc("partes/" + v.id + "-" + i).delete(); } catch {}
    return id;
  }
}

// ---- Estado ----
let guarda = null, baixador = null, cofre = null, versao = null, pendente = false, fila = Promise.resolve();
const texto = (e, c) => { const v = e.fields.get(c); return v == null ? "" : typeof v === "string" ? v : v.getText(); };
const cred = s => new K.Credentials(K.ProtectedValue.fromString(s.normalize("NFC")));
const buf = u => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength);
function reforcar(k) {
  if (k.header.versionMajor !== 4) k.setVersion(4);
  const V = K.VarDictionary.ValueType, I = K.Int64, p = k.header.kdfParameters, num = c => { const v = p.get(c); return typeof v === "number" ? v : v?.value || 0; };
  const id = p.get("$UUID"), ehId = id && K.ByteUtils.bytesToBase64(id) === K.Consts.KdfId.Argon2id;
  if (ehId && num("M") >= KDF.M && num("I") >= KDF.I) return;
  k.setKdf(K.Consts.KdfId.Argon2id);
  const q = k.header.kdfParameters; q.set("M", V.UInt64, I.from(KDF.M)); q.set("I", V.UInt64, I.from(KDF.I)); q.set("P", V.UInt32, KDF.P);
}
async function abrirBytes(u, senha) {
  try { return await K.Kdbx.load(buf(u), typeof senha === "string" ? cred(senha) : senha); }
  catch (e) { throw e?.code ? e : { code: K.Consts.ErrorCodes.FileCorrupt }; }
}
// Aceita o .kdbx direto ou a cópia .zip que este cofre gera.
function tirarDoZip(u) {
  if (u[0] !== 0x50 || u[1] !== 0x4b) return u;
  let total = 0; const z = unzipSync(u, { filter: f => /\.kdbx$/i.test(f.name) && (total += f.originalSize) < 64 * MB }), n = Object.keys(z)[0];
  if (!n) throw { code: "sem-kdbx" }; return z[n];
}
function erro(e) {
  const c = e?.code, E = K.Consts.ErrorCodes;
  if (c === E.InvalidKey) return casa ? "Não abriu. Confira o que você digitou." : "A senha não abriu. Confira maiúsculas, espaços e acentos.";
  if (c === E.BadSignature || c === E.InvalidVersion || c === "sem-kdbx") return "Esse arquivo não é um cofre KeePass.";
  if (c === E.FileCorrupt || c === "estragado" || c === "falta-parte") return "O arquivo do cofre está incompleto ou foi alterado, então não abri.";
  if (c === E.Unsupported) return "Esse cofre usa uma configuração que esta versão ainda não abre.";
  if (c === "quota_exceeded") return "O espaço acabou. Baixe uma cópia e tire arquivos grandes.";
  if (c === "ocupado") return "Outro aparelho está salvando agora. Tente de novo em instantes.";
  if (c === "grande") return "O cofre passou de " + tam(MAX_COFRE) + ". Tire algum arquivo grande.";
  if (c === "sem-espaco") return "Este navegador não deixou guardar o cofre. Saia da janela anônima e confira o espaço livre.";
  if (c === "sem-sorte") return "O sorteio seguro deste aparelho falhou, então não gerei nada. Atualize o navegador ou use outro aparelho.";
  if (c === "sem-servidor") return "Não consegui falar com a rede. Confira a internet e tente de novo.";
  if (c === "nada") return "Não achei nenhum cofre com essas palavras. Confira se o outro aparelho mostra que salvou na rede.";
  if (casa) return "Algo falhou neste aparelho. Tente de novo.";
  return "Não consegui falar com o lugar onde o cofre fica. Confira a internet e tente de novo.";
}

// ---- Entrada ----
const campoChave = () => casa ? casa.campo() : [...campoSenha("senha", "Senha do cofre"), verSenha("senha")];
const passo = (...n) => { const p = $("passo"); p.replaceChildren(...n.flat().filter(Boolean)); p.querySelector("input,textarea,button")?.focus({ preventScroll: true }); };
const campoSenha = (id, rot, nova) => [h("label", { htmlFor: id }, rot), h("input", { id, type: "password", autocomplete: nova ? "new-password" : "current-password", autocapitalize: "none", spellcheck: false })];
const verSenha = (...ids) => h("button", { type: "button", className: "mini", style: "margin-top:12px", onclick: e => { const v = $(ids[0]).type === "password"; ids.forEach(i => $(i).type = v ? "text" : "password"); e.target.textContent = v ? "Esconder" : "Mostrar o que digitei"; } }, "Mostrar o que digitei");

async function telaInicial() {
  let atual = null;
  if (guarda) try { atual = await guarda.indice(); } catch (e) { return passo(h("h1", null, "Seu cofre"), h("p", null, erro(e)), h("div", { className: "btns" }, h("button", { className: "b sun", onclick: telaInicial }, "Tentar de novo"))); }
  if (atual) return telaAbrir(atual);
  passo(h("h1", null, "Seu cofre"), h("p", null, "Senhas, chaves e arquivos num lugar só. Tudo é trancado aqui no seu aparelho, antes de sair dele."),
    h("div", { className: "btns" }, h("button", { className: "b sun", onclick: casa ? casa.telaCriar : telaCriar }, "Criar cofre"), casa && h("button", { className: "b lt", onclick: casa.telaLigar }, "Ligar este aparelho"), h("button", { className: "b lt", onclick: telaArquivo }, "Já tenho um arquivo"), h("button", { className: "b lt", onclick: perguntarIA }, "Perguntar a uma IA")),
    !guarda && h("p", { className: "soft sm", style: "margin-top:20px" }, "Este é o cofre de um arquivo só. Ele funciona sem internet, e você guarda o arquivo onde quiser."));
}
function formulario(titulo, corpo, botao, fazer, voltar, rotulo = "Voltar") {
  const er = h("p", { className: "erro", role: "alert" }), b = h("button", { className: "b sun" }, botao);
  passo(h("h1", null, titulo), h("form", { onsubmit: async e => {
    e.preventDefault(); er.textContent = ""; b.disabled = true; const t = b.textContent; b.textContent = "Conferindo…"; await tela();
    try { const r = await fazer(); if (typeof r === "string") er.textContent = r; } catch (x) { er.textContent = erro(x); } b.disabled = false; b.textContent = t;
  } }, corpo, er, h("div", { className: "btns" }, b, voltar && h("button", { type: "button", className: "b lt", onclick: voltar }, rotulo))));
}
function telaAbrir(atual, digitar) {
  const abrirCom = async s => {
    const v = await guarda.indice(), u = await guarda.baixar(v);
    try { cofre = await abrirBytes(u, s); versao = v.id; }
    catch (e) { if (e?.code !== K.Consts.ErrorCodes.InvalidKey || !casa || !await casa.tentarSenhaNova(v, s).catch(() => false)) throw e; }
    await casa?.alinhar(s); entrar();
  };
  if (casa?.temDigital() && !digitar) casa.telaDigital(abrirCom, () => telaAbrir(atual, true));
  else formulario("Seu cofre", [h("p", { className: "soft" }, (casa ? "Guardado neste aparelho em " : "Salvo em ") + quando(atual.em)), ...campoChave()], "Abrir", async () => {
    if (!$("senha").value) return casa ? "Digite as palavras do cofre." : "Digite a senha do cofre.";
    const { frase, m } = casa ? casa.ler($("senha").value) : { frase: $("senha").value }; if (m) return m;
    await abrirCom(frase); casa?.oferecerDigital(frase);
  });
  if (atual.antigas?.length) $("passo").append(h("details", { style: "margin-top:22px" }, h("summary", null, "Abrir uma versão anterior"), h("p", { className: "soft sm" }, "Use se algo sumiu por engano. Ela só substitui a atual quando você salvar alguma coisa."),
    h("div", { className: "btns", style: "margin-top:12px" }, atual.antigas.map(v => h("button", { className: "b lt", onclick: () => telaAntiga(v, atual) }, quando(v.em))))));
}
function telaAntiga(v, atual) {
  formulario("Versão de " + quando(v.em), campoChave(), "Abrir esta versão", async () => { const { frase, m } = casa ? casa.ler($("senha").value) : { frase: $("senha").value }; if (m) return m; cofre = await abrirBytes(await guarda.baixar(v), frase); versao = atual.id; entrar(); }, telaInicial);
}
function telaArquivo() {
  formulario("Abrir um arquivo", [h("p", null, "Escolha um cofre KeePass (.kdbx) ou uma cópia baixada daqui."), h("label", { htmlFor: "arq" }, "Arquivo"), h("input", { id: "arq", type: "file" }), ...campoSenha("senha", casa ? "Senha ou palavras desse arquivo" : "Senha desse cofre"), verSenha("senha")], "Abrir", async () => {
    const f = $("arq").files[0]; if (!f) return "Escolha o arquivo."; if (f.size > MAX_COFRE + MB) throw { code: "grande" };
    const s = $("senha").value, frase = casa && F.ler(s).frase, k = await abrirBytes(tirarDoZip(new Uint8Array(await f.arrayBuffer())), frase || s); reforcar(k); if (casa) return casa.trouxe(k, frase); cofre = k; versao = null; entrar(); if (guarda) salvar();
  }, telaInicial);
}
function forca(s) {
  if (s.length < 14) return "Use pelo menos 14 caracteres. Seis palavras sorteadas são fáceis de copiar no papel.";
  if (new Set(s).size < 8) return "Essa senha repete demais. Varie mais.";
  if (/^(\d+|(.{1,6})\2+)$/.test(s)) return "Essa senha é fácil de adivinhar.";
}
const sortearFrase = () => Array.from({ length: 6 }, () => palavras.pt[sorteio(palavras.pt.length)]).join(" ");
function blocoSugestao() {
  const b = h("b", null, sortearFrase());
  return h("div", { id: "sugerida" }, h("span", { className: "sm" }, "Sugestão sorteada agora:"), b, h("button", { type: "button", className: "mini", style: "margin-top:10px", onclick: () => b.textContent = sortearFrase() }, "Sortear outra"));
}
const conferirNova = () => { const a = $("s1").value; return forca(a) || (a !== $("s2").value ? "As duas senhas estão diferentes." : contemFrase(a) ? AVISO_FRASE : null); };
function criar(s) { const k = K.Kdbx.create(cred(s), "Cofre"); reforcar(k); k.createRecycleBin(); k.getGroup(k.meta.recycleBinUuid).name = "Lixeira"; return k; }
function telaCriar() {
  formulario("Crie a senha do cofre", [h("p", null, "Copie num papel antes de continuar. Se perder essa senha, ninguém consegue abrir o cofre."), blocoSugestao(), ...campoSenha("s1", "Senha do cofre", true), ...campoSenha("s2", "Digite de novo, lendo do papel", true), verSenha("s1", "s2")], "Criar cofre", async () => {
    const m = conferirNova(); if (m) return m;
    cofre = criar($("s1").value); versao = null; entrar(); salvar();
  }, telaInicial);
}
function entrar() {
  $("porta").classList.add("abrindo"); pendente = false; $("aviso").hidden = true; $("busca").value = ""; estado(guarda ? "" : "Aberto. Baixe uma cópia depois de mudar algo.");
  casa?.entrou();
  $("nota").textContent = casa ? "O cofre mora neste aparelho. Uma cópia trancada, de até 300 KB, vai para servidores públicos, para seus outros aparelhos. Baixe também uma cópia: ela abre no KeePassDX e no KeePassXC. Lá, a senha são as 12 palavras inteiras, em minúsculas, com um espaço entre elas." : guarda ? "A cópia sai trancada pela senha do cofre, num .zip com o arquivo .kdbx dentro. Esse arquivo abre também no KeePassDX e no KeePassXC, sem precisar deste site." : "O arquivo .kdbx abre também no KeePassDX e no KeePassXC.";
  setTimeout(() => { $("passo").replaceChildren(); $("porta").hidden = true; $("dentro").hidden = false; scrollTo(0, 0); desenhar(); }, matchMedia("(prefers-reduced-motion:reduce)").matches ? 0 : 420);
  mexeu();
}
function trancar(motivo) {
  if (!cofre) return;
  cofre = null; versao = null; pendente = false; $("dlg").close(); $("dlg").replaceChildren(); $("lista").replaceChildren(); $("busca").value = ""; $("dentro").hidden = true; $("porta").hidden = false; $("porta").classList.remove("abrindo"); limparUrls();
  passo(h("h1", null, "Seu cofre"), h("p", null, "Trancado.")); telaInicial(); if (motivo) toast(motivo);
}

// ---- Salvar ----
const estado = t => $("estado").textContent = t;
function salvar(semAntigas, interno) {
  if (!guarda) { pendente = true; estado("Mudança ainda não guardada. Toque em Baixar cópia trancada."); return Promise.resolve(false); }
  const k = cofre; pendente = true; estado("Trancando e salvando…");
  return fila = fila.then(async () => {
    if (cofre !== k) return false; await tela();
    try {
      for (let vez = 0; ; vez++) {
        k.cleanup({ historyRules: true, binaries: true });
        const u = new Uint8Array(await k.save()); if (u.length > MAX_COFRE) throw { code: "grande" };
        try { const id = await guarda.salvar(u, versao, semAntigas); if (cofre === k) versao = id; break; }
        catch (e) {
          if (e?.code !== "mudou" || vez > 2) throw e;
          // Outro aparelho salvou antes: junta as duas versões e tenta de novo.
          if (!e.atual) throw { code: "falta-parte" };
          let outro; try { outro = await abrirBytes(await guarda.baixar(e.atual), k.credentials); k.merge(outro); } catch { throw { code: "conflito" }; }
          versao = e.atual.id; if (cofre === k) desenhar(); toast("Juntei com o que outro aparelho salvou.");
        }
      }
      await casa?.salvou(k, interno);
      if (cofre === k) { pendente = false; estado((casa ? "Salvo neste aparelho às " : "Salvo às ") + new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })); $("aviso").hidden = true; }
      return true;
    } catch (e) {
      if (cofre === k) { estado("Não salvou"); $("aviso").hidden = false; $("aviso").firstElementChild.textContent = (e?.code === "conflito" ? "Este cofre foi trocado em outro aparelho e não deu para juntar os dois." : erro(e)) + " Sua mudança está só nesta tela. Baixe uma cópia antes de sair."; }
      return false;
    }
  });
}
// O claude.ai só deixa baixar alguns tipos de arquivo. Os outros vão dentro de um .zip.
const ACEITOS = /\.(png|jpe?g|webp|gif|txt|json|md|csv|pdf|docx|xlsx|pptx|zip)$/i;
async function baixar(nome, u) {
  if (casa || !guarda) { const a = h("a", { href: URL.createObjectURL(new Blob([u])), download: nome }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60e3); return true; }
  if (!baixador) { toast("Esta tela não deixa baixar. Abra pelo navegador, no claude.ai."); return false; }
  if (!ACEITOS.test(nome)) { u = zipSync({ [nome.replace(/[\\/]/g, "_")]: u }, { level: 0 }); nome = nome.replace(/\.[^.]*$/, "") + ".zip"; }
  try { await baixador.save({ filename: nome, data: u }); return true; } catch (e) { toast(e?.code === "declined" ? "Você cancelou o download." : "Não deu para baixar aqui. Tente pelo navegador."); return false; }
}
async function baixarCopia() {
  const b = $("copia"); b.disabled = true; await fila; await tela();
  try {
    cofre.cleanup({ historyRules: true, binaries: true });
    const u = new Uint8Array(await cofre.save()), d = new Date(), p = n => String(n).padStart(2, "0"), nome = `cofre-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
    if (await baixar(nome + ".kdbx", u)) { if (!guarda) { pendente = false; estado("Cópia baixada às " + p(d.getHours()) + ":" + p(d.getMinutes())); } toast("Cópia trancada pronta. Guarde em mais de um lugar."); }
  } catch (e) { toast(erro(e)); } b.disabled = false;
}

// ---- Lista ----
const DES = {
  senha: '<path d="M15 5a8 8 0 0 1 3 15.400V36h4v4h-4v0h-6V20.400A8 8 0 0 1 15 5zm0 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6z" transform="translate(7 -.5)" fill="#ffc93c" fill-rule="evenodd"/>',
  arquivo: '<path d="M12 8h13l8 8v21H12z" fill="#fff"/><path d="M25 8l8 8h-8z" fill="#9cc9e0"/><path d="M17 23h11M17 29h11" stroke="#0e5263" stroke-width="2.500"/>',
  nota: '<path d="M10 10h24v18l-7 7H10z" fill="#ffc93c"/><path d="M34 28h-7v7z" fill="#c98d12"/><path d="M15 17h14M15 23h9" stroke="#10303a" stroke-width="2.500"/>' };
const FUNDO = { senha: "#0e5263", arquivo: "#1c5fa8", nota: "#b93f26" };
const icone = t => { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); s.setAttribute("viewBox", "0 0 44 44"); s.setAttribute("aria-hidden", "true"); s.innerHTML = `<rect width="44" height="44" rx="13" fill="${FUNDO[t]}"/>` + DES[t]; return s; };
const tipo = e => texto(e, "Password") || texto(e, "UserName") || texto(e, "URL") ? "senha" : e.binaries.size ? "arquivo" : "nota";
const lixo = () => cofre.meta.recycleBinEnabled !== false && cofre.meta.recycleBinUuid ? cofre.getGroup(cofre.meta.recycleBinUuid) : null;
function entradas(naLixeira) {
  const L = lixo(), out = [], anda = (g, d) => { const dentro = d || g === L; if (dentro === naLixeira) out.push(...g.entries); g.groups.forEach(x => anda(x, dentro)); };
  anda(cofre.getDefaultGroup(), false); return out;
}
const sim = s => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
function desenhar() {
  if (!cofre) return;
  const q = sim($("busca").value.trim()), todas = entradas(false), v = todas.filter(e => !q || sim([texto(e, "Title"), texto(e, "UserName"), texto(e, "URL"), texto(e, "Notes"), ...e.binaries.keys()].join(" ")).includes(q)).sort((a, b) => texto(a, "Title").localeCompare(texto(b, "Title"), "pt"));
  $("lista").replaceChildren(...v.map(e => { const t = tipo(e), n = e.binaries.size; return h("li", null, h("button", { className: "item", onclick: () => ver(e) }, icone(t), h("div", null, h("h3", null, texto(e, "Title") || "Sem nome"), h("p", null, [texto(e, "UserName"), n ? n + (n === 1 ? " arquivo" : " arquivos") : ""].filter(Boolean).join(" · ") || { senha: "Senha", arquivo: "Arquivo", nota: "Anotação" }[t])))); }));
  $("vazio").hidden = v.length > 0;
  if (!v.length) $("vazio").replaceChildren(q ? "Nada com esse nome." : h("div", null, h("p", null, "O cofre está vazio. Encha com exemplos para experimentar, ou guarde a primeira coisa."), h("div", { className: "btns" }, h("button", { className: "b lt", onclick: exemplos }, "Encher com exemplos"))));
}
function nova() { const L = cofre.getDefaultGroup(); return cofre.createEntry(L); }
function por(e, c, v) { if (c === "Password") e.fields.set(c, K.ProtectedValue.fromString(v)); else e.fields.set(c, v); }
async function exemplos() {
  const a = nova(); por(a, "Title", "Loja de mentira"); por(a, "UserName", "fulano@exemplo.com"); por(a, "Password", gerar({ ...gosto, modo: "senha", senha: 20 })); por(a, "URL", "https://example.com");
  const b = nova(); por(b, "Title", "Chave de mentira"); b.binaries.set("chave-de-mentira.txt", await cofre.createBinary(K.ProtectedValue.fromString("Isto é só um teste.\nNão é uma chave de verdade.")));
  const c = nova(); por(c, "Title", "Anotação de mentira"); por(c, "Notes", "O gato se chama Bigode."); desenhar(); salvar();
}

// ---- Janelas ----
let urls = []; const limparUrls = () => { urls.forEach(u => URL.revokeObjectURL(u)); urls = []; };
function janela(...n) { limparUrls(); const d = $("dlg"); d.replaceChildren(...n.flat().filter(Boolean)); if (!d.open) d.showModal(); d.scrollTop = 0; }
const fechar = (r = "Fechar") => h("button", { type: "button", className: "b lt", onclick: () => $("dlg").close() }, r);
$("dlg").addEventListener("close", () => { limparUrls(); $("dlg").replaceChildren(); });
let relogio;
async function copiar(t, oque) {
  try { await navigator.clipboard.writeText(t); } catch { return toast("Não consegui copiar. Toque em Mostrar e copie à mão."); }
  toast(oque + " na área de transferência por 30 segundos."); clearTimeout(relogio);
  relogio = setTimeout(async () => { try { await navigator.clipboard.writeText(""); toast("Limpei a área de transferência."); } catch { toast("Não consegui limpar a área de transferência. Copie outra coisa por cima."); } }, LIMPAR);
}
// Texto fixo que explica o cofre, para colar em qualquer IA. Nada do que está guardado entra nele. Teto: 1.500 letras.
const TEXTO_IA = `Tenho dúvidas sobre um cofre de senhas que uso no navegador. Use os fatos abaixo e me responda em português simples, com passos curtos. Se a resposta não estiver aqui, diga que não sabe.

REGRA: não me peça minhas palavras, senhas nem o que guardo no cofre. Se eu mandar, me avise para parar.

O QUE É
- Guarda senhas, chaves, arquivos e anotações num arquivo trancado do tipo KeePass (.kdbx). O arquivo abre também no KeePassXC e no KeePassDX.

COMO FUNCIONA
- O cofre abre com 12 palavras anotadas no papel, ou com uma senha, se veio de um arquivo antigo.
- Tudo é trancado no aparelho antes de sair dele.
- Na versão com endereço próprio, outros aparelhos recebem uma cópia trancada pela rede Nostr, até 300 KB. Acima disso, o cofre fica só no aparelho.
- "Baixar cópia trancada" salva o arquivo para guardar em outro lugar.
- O gerador cria senhas e PINs. A Lixeira guarda o que foi apagado.
- Limite: arquivo de até 10 MB.

CUIDADOS
- Perdeu as palavras, perdeu o cofre: ninguém recupera.
- Não passou por auditoria independente.
- Aparelho com vírus pode ver o cofre aberto.
- Não serve para palavras de carteira de criptomoeda. Nunca use as mesmas palavras nos dois.
- Baixe cópias de tempos em tempos.

MINHA DÚVIDA: `;
function perguntarIA() {
  const t = h("textarea", { id: "iatexto", readOnly: true, rows: 9 }, TEXTO_IA), av = h("p", { id: "iaaviso", role: "status", style: "margin-top:12px;font-weight:600" });
  t.setAttribute("aria-label", "Texto para a IA");
  janela(h("h2", { id: "dt" }, "Perguntar a uma IA"), h("p", { style: "margin:8px 0 14px" }, "Copie este texto, cole na IA que você usa e escreva a sua dúvida no fim."), t,
    h("p", { className: "soft sm", style: "margin-top:10px" }, "Ele só explica o cofre. Nada do que você guardou entra nele. Nunca mande as suas palavras ou senhas para uma IA."), av,
    h("div", { className: "btns" }, h("button", { type: "button", className: "b", onclick: async () => {
      let certo = true; try { await navigator.clipboard.writeText(TEXTO_IA); } catch { certo = false; t.focus(); t.select(); }
      av.textContent = certo ? "Copiado. Agora abra a sua IA e cole." : "Não deu para copiar sozinho. O texto já está marcado: segure nele e toque em Copiar.";
    } }, "Copiar texto"), fechar()));
}
function ver(e) {
  const linha = (rot, c, segredo) => { const v = texto(e, c); if (!v) return []; const dd = h("div", { className: "g" + (segredo ? " mono" : "") }, segredo ? "••••••••••" : v);
    return [h("dt", null, rot), h("dd", { className: "lin" }, dd, segredo && h("button", { className: "mini", onclick: x => { const m = x.target.textContent === "Mostrar"; dd.textContent = m ? v : "••••••••••"; x.target.textContent = m ? "Esconder" : "Mostrar"; } }, "Mostrar"), h("button", { className: "mini", onclick: () => copiar(v, rot) }, "Copiar"))]; };
  const url = texto(e, "URL"), extras = [...e.fields].filter(([k, v]) => !["Title", "UserName", "Password", "URL", "Notes"].includes(k) && (typeof v === "string" ? v : v.byteLength)).flatMap(([k, v]) => linha(k, k, typeof v !== "string"));
  janela(h("h2", { id: "dt" }, texto(e, "Title") || "Sem nome"), h("dl", null, linha("Usuário", "UserName"), linha("Senha", "Password", true),
    url ? [h("dt", null, "Site"), h("dd", null, /^https?:\/\//i.test(url) ? h("a", { href: url, target: "_blank", rel: "noopener noreferrer", style: "color:var(--blue)" }, url) : url)] : null,
    linha("Anotação", "Notes"), extras, e.binaries.size ? [h("dt", null, "Arquivos"), h("dd", null, [...e.binaries].map(([n, b]) => arquivo(n, b)))] : null),
    h("div", { className: "btns" }, h("button", { className: "b", onclick: () => editar(e) }, "Mudar"), fechar(), h("button", { className: "b lt per", onclick: () => { $("dlg").close(); jogarFora(e); } }, "Jogar fora")));
}
const conteudo = b => { const v = b.value ?? b; return v instanceof K.ProtectedValue ? v.getBinary() : new Uint8Array(v); };
function arquivo(n, b) {
  const u = conteudo(b), img = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif" }[n.split(".").pop().toLowerCase()], txt = /\.(txt|md|json|csv|pem|env|conf|ya?ml|log)$/i.test(n) && u.length < 200 * 1024;
  const cx = h("div", { className: "arq" }), l = h("div", { className: "lin" }, h("span", { className: "g" }, n + " (" + tam(u.length) + ")"));
  if (img || txt) l.append(h("button", { className: "mini", onclick: x => {
    if (cx.children.length > 1) { cx.lastChild.remove(); x.target.textContent = "Ver"; return; }
    if (img) { const s = URL.createObjectURL(new Blob([u], { type: img })); urls.push(s); cx.append(h("img", { className: "previa", src: s, alt: n })); } else cx.append(h("div", { className: "previa mono" }, new TextDecoder().decode(u)));
    x.target.textContent = "Esconder"; } }, "Ver"));
  l.append(h("button", { className: "mini", onclick: () => baixar(n, u.slice()) }, "Baixar")); cx.append(l); return cx;
}
function jogarFora(e) { cofre.meta.recycleBinEnabled = true; cofre.remove(e); const L = lixo(); if (L && L.name === "Recycle Bin") L.name = "Lixeira"; desenhar(); salvar(); toast("Foi para a Lixeira."); }

// ---- Misturar a sorte ----
// Todo toque na página entra na mistura. Das teclas, só a hora: nunca qual tecla foi.
["pointermove", "pointerdown"].forEach(t => addEventListener(t, e => { for (const x of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) A.juntar("dedo", x.clientX, x.clientY, x.pressure || 0, x.timeStamp, performance.now()); }, { capture: true, passive: true }));
addEventListener("keydown", e => A.juntar("tecla", e.timeStamp, performance.now()), { capture: true, passive: true });
const TOQUES = 160, DADOS = 50;
// Área para passar o dedo e campo para dados. "pronto" é chamado quando uma das duas basta. "misturar" fecha a conta.
function areaDaSorte(pronto = () => {}) {
  let n = 0, antes = null, cor = 0; const CORES = ["#ffc93c", "#cf5a3c", "#2a70bd", "#3b9a72"];
  const tela = h("canvas", { width: 640, height: 300, "aria-hidden": "true" }), diz = h("p", { role: "status" }, "Rabisque aqui com o dedo ou o mouse"), barra = h("div", { className: "barra" }, h("i"));
  const conta = () => { if (++n > TOQUES) return; barra.firstChild.style.width = n / TOQUES * 100 + "%"; if (n === TOQUES) { diz.textContent = "Pronto, já misturou bem"; pronto(); } };
  const pad = h("div", { id: "rabisco", tabIndex: 0, role: "group", "aria-label": "Rabisque aqui ou, no teclado, aperte teclas sem ordem", onpointerdown: () => { antes = null; cor++; }, onpointermove: e => {
    const r = tela.getBoundingClientRect(), p = [(e.clientX - r.left) * 640 / r.width, (e.clientY - r.top) * 300 / r.height]; if (antes && Math.hypot(p[0] - antes[0], p[1] - antes[1]) < 3) return;
    if (antes) { const c = tela.getContext("2d"); c.strokeStyle = CORES[(cor + (n >> 5)) % 4]; c.lineWidth = 9; c.lineCap = "round"; c.beginPath(); c.moveTo(...antes); c.lineTo(...p); c.stroke(); } antes = p; conta();
  }, onpointerleave: () => antes = null, onkeydown: e => { if (e.key !== "Tab" && !e.repeat) { conta(); conta(); } } }, tela, diz);
  const dd = h("input", { id: "dados", className: "mono", inputMode: "numeric", autocomplete: "off", placeholder: "Ex.: 4 1 6 3 2", oninput: () => { const k = dd.value.replace(/[^1-6]/g, "").length; quantos.textContent = k ? k + (k === 1 ? " dado" : " dados") + (k < DADOS ? ". Com " + DADOS + ", eles bastam sozinhos." : ". Já bastam sozinhos.") : ""; if (k >= DADOS) pronto(); } }), quantos = h("p", { className: "soft sm", role: "status", style: "margin-top:6px" });
  return { no: [pad, barra, h("details", { style: "margin-top:8px" }, h("summary", null, "Juntar dados de jogar (opcional)"), h("label", { htmlFor: "dados", style: "margin-top:0" }, "O que saiu em cada dado, de 1 a 6"), dd, quantos)], misturar: () => { A.juntarDados(dd.value); dd.value = ""; quantos.textContent = ""; } };
}

// ---- Gerador de senhas e PINs ----
const CLASSES = { min: "abcdefghijklmnopqrstuvwxyz", mai: "ABCDEFGHIJKLMNOPQRSTUVWXYZ", num: "0123456789" }, PARECIDAS = /[lIio0O1|]/g, SIMBOLOS = "!@#$%&*-_+=?.";
// O que a pessoa escolheu por último, só até fechar a página.
const gosto = { modo: "senha", senha: 20, pin: 6, min: true, mai: true, num: true, esp: true, simbolos: SIMBOLOS, claras: true };
const soSimbolos = t => [...new Set(t.replace(/[^!-\/:-@[-`{-~]/g, ""))].join("");
const grupos = o => [...["min", "mai", "num"].filter(c => o[c]).map(c => CLASSES[c]), o.esp && o.simbolos].filter(Boolean).map(g => o.claras ? g.replace(PARECIDAS, "") : g).filter(Boolean);
// PINs que qualquer um tenta primeiro: repetidos, em sequência, em pares iguais ou com cara de ano.
const pinObvio = p => { const d = [...p].map(Number), passo = d.slice(1).map((x, i) => (x - d[i] + 10) % 10); return new Set(d).size < Math.min(3, p.length - 1) || [0, 1, 9].some(k => passo.every(x => x === k)) || /^(.+)\1+$/.test(p) || /^(19|20)\d\d$/.test(p); };
// Sorteia tudo de novo até ter ao menos um de cada tipo pedido: assim nenhuma posição fica previsível.
function gerar(o = gosto) {
  if (o.modo === "pin") { let p; do p = Array.from({ length: o.pin }, () => sorteio(10)).join(""); while (pinObvio(p)); return p; }
  const g = grupos(o), todas = g.join(""); if (!g.length) return ""; let s;
  do s = Array.from({ length: o.senha }, () => todas[sorteio(todas.length)]).join(""); while (!g.every(x => [...s].some(c => x.includes(c)))); return s;
}
function gerador(...botoes) {
  const o = gosto, sai = h("output", { className: "mono", id: "gerada" }), dica = h("p", { className: "soft sm", role: "status" }), opcoes = h("div"); let atual = "";
  const sorte = areaDaSorte(), novo = () => {
    sorte.misturar(); try { atual = gerar(); } catch (e) { atual = ""; pes.forEach(b => b.disabled = true); sai.textContent = "Não gerei"; dica.textContent = erro(e); return; } sai.textContent = atual || "Escolha pelo menos um tipo"; pes.forEach(b => b.disabled = !atual);
    const bits = o.senha * Math.log2(grupos(o).join("").length || 1);
    dica.textContent = o.modo === "pin" ? (o.pin < 8 ? "PIN curto só protege onde há limite de tentativas, como banco e celular." : "Bom para cadeado, alarme e aplicativo que só aceita número.") : !atual ? "" : bits < 50 ? "Fraca. Aumente o tamanho ou junte mais tipos." : bits < 75 ? "Boa." : "Muito forte.";
  };
  const ficha = (t, ligada, f) => h("button", { type: "button", className: "mini ficha", "aria-pressed": String(ligada), onclick: () => { f(); montar(); novo(); } }, t);
  const montar = () => {
    const pin = o.modo === "pin", k = pin ? "pin" : "senha", max = pin ? 12 : 64;
    const n = h("input", { id: "gn", type: "number", inputMode: "numeric", min: 4, max, value: o[k], oninput: () => { const v = Math.floor(+n.value); if (v >= 4 && v <= max) { o[k] = v; fichas(); novo(); } }, onchange: () => { n.value = o[k]; } });
    const linha = h("div", { className: "lin" }), fichas = () => linha.replaceChildren(...(pin ? [4, 6, 8] : [8, 12, 16, 20]).map(x => ficha(String(x), o[k] === x, () => o[k] = x)), n); fichas();
    const marca = (c, t) => h("label", { className: "marca" }, h("input", { type: "checkbox", checked: o[c], onchange: x => { o[c] = x.target.checked; if (c === "esp") montar(); novo(); } }), t);
    const si = h("input", { id: "gs", className: "mono", value: o.simbolos, autocomplete: "off", autocapitalize: "none", spellcheck: false, oninput: () => { o.simbolos = soSimbolos(si.value); novo(); }, onchange: () => { si.value = o.simbolos; } });
    opcoes.replaceChildren(h("div", { className: "lin" }, ficha("Senha", !pin, () => o.modo = "senha"), ficha("PIN, só números", pin, () => o.modo = "pin")), h("label", { htmlFor: "gn" }, pin ? "Quantos números" : "Tamanho"), linha,
      ...(pin ? [] : [h("div", { className: "marcas" }, marca("mai", "Maiúsculas"), marca("min", "Minúsculas"), marca("num", "Números"), marca("esp", "Símbolos"), marca("claras", "Sem parecidas (l, 1, O, 0)")), ...(o.esp ? [h("label", { htmlFor: "gs" }, "Símbolos permitidos"), si, h("p", { className: "soft sm", style: "margin-top:6px" }, "Apague os que o site não aceita.")] : [])]));
  };
  const pes = botoes.map(([t, f, forte]) => h("button", { type: "button", className: forte ? "b" : "b lt", onclick: () => f(atual) }, t));
  montar(); const r = h("div", { className: "gerador", onkeydown: e => { if (e.key === "Enter" && e.target.tagName === "INPUT") e.preventDefault(); } }, sai, dica, opcoes, h("div", { className: "btns" }, pes[0], h("button", { type: "button", className: "b lt", onclick: novo }, "Sortear outra"), pes.slice(1)), h("details", { style: "margin-top:8px" }, h("summary", null, "Misturar mais sorte"), h("p", { className: "soft sm" }, "Cada senha já mistura o sorteio seguro do aparelho com seus toques na tela. Rabisque ou jogue dados e depois toque em Sortear outra."), sorte.no)); novo(); return r;
}
function telaGerar() {
  janela(h("h2", { id: "dt" }, "Gerar senha ou PIN"), gerador(["Guardar no cofre", s => editar(null, "senha", s), true], ["Copiar", s => copiar(s, gosto.modo === "pin" ? "PIN" : "Senha")]), h("div", { className: "btns" }, fechar()));
}
// Reconhece a frase de recuperação de carteira: 12 ou mais palavras seguidas da lista oficial.
const LISTAS = Object.values(palavras).map(l => new Set(l));
const AVISO_FRASE = "Isso parece a frase de recuperação de uma carteira. Ela fica fora do cofre, só no papel.";
function contemFrase(s) { const w = sim(s).split(/[^a-z]+/).filter(Boolean); return LISTAS.some(l => { let n = 0; return w.some(x => (n = l.has(x) ? n + 1 : 0) >= 12); }); }

function editar(e, t, pronta) {
  const novo = !e; t = t || (e ? tipo(e) : "senha"); const v = c => e ? texto(e, c) : "", tirar = new Set(), er = h("p", { className: "erro", role: "alert" });
  const campo = (id, rot, val, x) => [h("label", { htmlFor: id }, rot), h("input", { id, value: val, autocomplete: "off", autocapitalize: "none", spellcheck: false, ...x })];
  const caixa = h("div"), olho = () => $("fp").closest(".lin").querySelector(".mini");
  const senha = [h("label", { htmlFor: "fp" }, "Senha"), h("div", { className: "lin" }, h("div", { className: "g" }, h("input", { id: "fp", className: "mono", type: pronta ? "text" : "password", value: pronta || v("Password"), autocomplete: "off", autocapitalize: "none", spellcheck: false })),
    h("button", { type: "button", className: "mini", onclick: x => { const m = $("fp").type === "password"; $("fp").type = m ? "text" : "password"; x.target.textContent = m ? "Esconder" : "Mostrar"; } }, pronta ? "Esconder" : "Mostrar"), h("button", { type: "button", className: "mini", "aria-expanded": "false", onclick: x => { const abre = !caixa.firstChild; x.target.setAttribute("aria-expanded", abre); caixa.replaceChildren(...(abre ? [gerador(["Usar esta", s => { $("fp").value = s; $("fp").type = "text"; olho().textContent = "Esconder"; caixa.replaceChildren(); x.target.setAttribute("aria-expanded", "false"); $("fp").focus(); }, true])] : [])); } }, "Gerar")), caixa];
  const acesso = [campo("fu", "Usuário ou e-mail", v("UserName")), senha, campo("fs", "Site", v("URL"), { inputMode: "url" })];
  const arqs = [h("label", { htmlFor: "ff" }, "Arquivos"), e && [...e.binaries.keys()].map(n => { const l = h("div", { className: "arq lin" }, h("span", { className: "g" }, n), h("button", { type: "button", className: "mini", onclick: () => { tirar.add(n); l.remove(); } }, "Tirar")); return l; }), h("input", { id: "ff", type: "file", multiple: true }), casa && h("p", { className: "soft sm", style: "margin-top:6px" }, "O cofre inteiro, até 300 KB, vai para seus outros aparelhos. Acima disso, fica só neste.")].flat();
  const notas = [h("label", { htmlFor: "fn" }, "Anotação"), h("textarea", { id: "fn", value: v("Notes"), autocomplete: "off", spellcheck: false })];
  const mais = (r, c) => h("details", { style: "margin-top:12px" }, h("summary", null, r), c.flat(2));
  const b = h("button", { className: "b" }, "Guardar");
  janela(h("h2", { id: "dt" }, novo ? { senha: "Guardar senha", arquivo: "Guardar arquivo", nota: "Guardar anotação" }[t] : "Mudar"), h("form", { onsubmit: async x => {
    x.preventDefault(); er.textContent = ""; const titulo = $("ft").value.trim(); if (!titulo) return er.textContent = "Dê um nome, para achar depois.";
    const campos = { Title: titulo, UserName: $("fu").value.trim(), Password: $("fp").value, URL: $("fs").value.trim(), Notes: $("fn").value };
    if (Object.values(campos).some(contemFrase)) return er.textContent = AVISO_FRASE;
    b.disabled = true; const dono = cofre;
    try {
      const novos = []; for (const f of $("ff").files) { if (f.size > MAX_ARQUIVO) throw f.name + " passa de " + tam(MAX_ARQUIVO) + "."; const u = new Uint8Array(await f.arrayBuffer()); if (u.length < 100000 && contemFrase(new TextDecoder().decode(u))) throw f.name + ": " + AVISO_FRASE; novos.push([f.name, u]); }
      const soma = novos.reduce((n, [, u]) => n + u.length, 0) + dono.binaries.getAllWithHashes().reduce((n, x) => n + x.value.byteLength, 0); if (soma > MAX_COFRE - MB) throw "Não cabe. O cofre guarda até " + tam(MAX_COFRE) + " no total.";
      if (cofre !== dono) return;
      const alvo = e || nova(); if (e) e.pushHistory();
      for (const [c, val] of Object.entries(campos)) por(alvo, c, val);
      tirar.forEach(n => alvo.binaries.delete(n));
      for (const [n, u] of novos) { let nome = n, i = 2; while (alvo.binaries.has(nome)) nome = n.replace(/(\.[^.]*)?$/, " (" + i++ + ")$1"); alvo.binaries.set(nome, await dono.createBinary(K.ProtectedValue.fromBinary(buf(u)))); }
      alvo.times.update(); $("dlg").close(); desenhar(); salvar();
    } catch (m) { er.textContent = typeof m === "string" ? m : "Não consegui ler o arquivo."; b.disabled = false; }
  } }, campo("ft", "Nome", v("Title"), { autocapitalize: "sentences" }), t === "senha" ? [acesso, notas, mais("Juntar arquivos", arqs)].flat(3) : t === "arquivo" ? [arqs, notas, mais("Usuário, senha e site", acesso)].flat(3) : [notas, mais("Juntar arquivos", arqs), mais("Usuário, senha e site", acesso)].flat(3), er, h("div", { className: "btns" }, b, fechar("Cancelar"))));
  if (e?.binaries.size) $("ff").closest("details")?.setAttribute("open", ""); $("ft").focus();
}
function verLixeira() {
  const L = entradas(true);
  janela(h("h2", { id: "dt" }, "Lixeira"), L.length ? L.map(e => h("div", { className: "arq lin" }, h("span", { className: "g" }, texto(e, "Title") || "Sem nome"), h("button", { className: "mini", onclick: () => { cofre.move(e, cofre.getDefaultGroup()); desenhar(); salvar(); verLixeira(); } }, "Trazer de volta"),
    h("button", { className: "mini", style: "color:var(--red)", onclick: x => { if (x.target.dataset.ok) { cofre.move(e, null); salvar(); verLixeira(); } else { x.target.dataset.ok = 1; x.target.textContent = "Apagar mesmo?"; } } }, "Apagar"))) : h("p", { style: "margin-top:10px" }, "Está vazia."), h("div", { className: "btns" }, fechar()));
}
function trocarSenha() {
  const er = h("p", { className: "erro", role: "alert" }), b = h("button", { className: "b" }, "Trocar");
  janela(h("h2", { id: "dt" }, "Trocar a senha do cofre"), h("p", { style: "margin-top:8px" }, "Copie a senha nova no papel antes. As cópias que você já baixou continuam abrindo com a antiga."), h("form", { onsubmit: async x => {
    x.preventDefault(); er.textContent = ""; const a = cred($("s0").value); await a.ready;
    if (a.passwordHash.toBase64() !== cofre.credentials.passwordHash.toBase64()) return er.textContent = "A senha atual não confere.";
    const m = conferirNova(); if (m) return er.textContent = m;
    b.disabled = true; await fila; await cofre.credentials.setPassword(K.ProtectedValue.fromString($("s1").value.normalize("NFC"))); cofre.meta.keyChanged = new Date(); reforcar(cofre); $("dlg").close();
    if (await salvar(true)) toast("Senha trocada. As versões anteriores guardadas aqui foram apagadas.");
  } }, campoSenha("s0", "Senha atual"), blocoSugestao(), campoSenha("s1", "Senha nova", true), campoSenha("s2", "Digite de novo, lendo do papel", true), verSenha("s1", "s2"), er, h("div", { className: "btns" }, b, fechar("Cancelar"))));
}

// ---- Tranca sozinho ----
let ocioso, saiu = 0;
function mexeu() { clearTimeout(ocioso); if (cofre) ocioso = setTimeout(tentarTrancar, OCIOSO); }
async function tentarTrancar() { await fila; if (pendente) { mexeu(); return; } trancar("Tranquei porque ficou parado."); }
["pointerdown", "keydown", "input"].forEach(t => addEventListener(t, mexeu, { capture: true, passive: true }));
document.addEventListener("visibilitychange", () => { if (document.hidden) saiu = Date.now(); else if (cofre && saiu && Date.now() - saiu > ESCONDIDO) tentarTrancar(); });
addEventListener("beforeunload", e => { if (cofre && pendente) e.preventDefault(); });

$("gerar").onclick = telaGerar;
$("trancar").onclick = async () => { $("trancar").disabled = true; await fila; $("trancar").disabled = false; if (pendente && !$("trancar").dataset.ok) { $("trancar").dataset.ok = 1; setTimeout(() => delete $("trancar").dataset.ok, 6000); return toast("Há mudança não salva. Toque de novo para trancar mesmo assim."); } delete $("trancar").dataset.ok; trancar(); };
$("busca").oninput = desenhar; $("copia").onclick = baixarCopia; $("lixeira").onclick = verLixeira; $("ia").onclick = perguntarIA; $("trocar").onclick = () => casa ? casa.trocar() : trocarSenha(); $("denovo").onclick = () => salvar();
document.querySelectorAll("[data-novo]").forEach(b => b.onclick = () => editar(null, b.dataset.novo));

(async () => {
  try { A.testar(); } catch (e) { return passo(h("h1", null, "Seu cofre"), h("p", null, erro(e))); }
  if (globalThis.CofreCasa) {
    // O cofre não abre dentro de outra página: ela poderia enganar os toques.
    if (top !== self) return passo(h("h1", null, "Seu cofre"), h("p", null, "Abra o cofre direto pelo endereço dele, não dentro de outra página."));
    const G = { get cofre() { return cofre; }, set cofre(v) { cofre = v; }, set versao(v) { versao = v; }, get fila() { return fila; }, get pendente() { return pendente; } };
    casa = CofreCasa({ R, F, D, K, h, $, eu: eu.slice(1), sha, erro, abrirBytes, estado, toast, desenhar, salvar, formulario, janela, fechar, tela, trancar, entrar, telaInicial, passo, sorteio, areaDaSorte, sim, criar, reforcar, G });
    try { guarda = await casa.iniciar(); } catch (e) { return passo(h("h1", null, "Seu cofre"), h("p", null, erro(e))); }
    return telaInicial();
  }
  if (window.claude?.use) {
    const aviso = setTimeout(() => passo(h("h1", null, "Seu cofre"), h("p", null, "Está demorando para achar o cofre. Confira a internet e se você entrou no claude.ai com a sua conta.")), 10000);
    let db = null; try { db = await window.claude.use("db"); } catch {} clearTimeout(aviso);
    if (!db) return passo(h("h1", null, "Seu cofre"), h("p", null, "Esta tela não consegue guardar o cofre. Abra pelo claude.ai, com a sua conta."));
    guarda = new Nuvem(db); window.claude.use("downloads").then(d => baixador = d, () => {});
  }
  telaInicial();
})();
}
