"use strict";
// A casa: guarda o cofre neste aparelho e sincroniza a cópia trancada com os outros. Só entra na versão com endereço próprio.
// Usa as funções de cofre.js, recebidas em "c", e nunca toca no conteúdo aberto fora delas.
globalThis.CofreCasa = c => {
const { R, F, D, K, h, $, eu, sha, erro, abrirBytes, estado, toast, desenhar, salvar, formulario, janela, fechar, tela, trancar, entrar, telaInicial, passo, sorteio, areaDaSorte, sim, criar, reforcar, G } = c;
const GUARDAR = 3;

// No aparelho: IndexedDB. A troca da versão atual é uma transação só, então duas abas não se atropelam.
class Aparelho {
  static async abrir() {
    const db = await new Promise((ok, no) => { const q = indexedDB.open("cofre", 1); q.onupgradeneeded = () => q.result.createObjectStore("k"); q.onsuccess = () => ok(q.result); q.onerror = () => no({ code: "sem-espaco" }); });
    navigator.storage?.persist?.().catch(() => {}); return Object.assign(new Aparelho(), { db });
  }
  tx(modo, f) { return new Promise((ok, no) => { const t = this.db.transaction("k", modo), s = t.objectStore("k"); let v, err; t.oncomplete = () => ok(v); t.onabort = t.onerror = () => no(err || { code: t.error?.name === "QuotaExceededError" ? "quota_exceeded" : "sem-espaco" }); f(s, x => v = x, e => { err = e; t.abort(); }); }); }
  ler(k) { return this.tx("readonly", (s, sai) => { s.get(k).onsuccess = e => sai(e.target.result); }); }
  gravar(k, v) { return this.tx("readwrite", s => { s.put(v, k); }); }
  apagar(k) { return this.tx("readwrite", s => { s.delete(k); }); }
  apagarTudo() { return this.tx("readwrite", s => { s.clear(); }); }
  async indice() { return await this.ler("atual") || null; }
  async baixar(v) { const u = await this.ler("b/" + v.id); if (!u) throw { code: "falta-parte" }; if (await sha(u) !== v.sha) throw { code: "estragado" }; return u; }
  async salvar(u, esperado, semAntigas) {
    const id = "v" + Date.now().toString(36) + crypto.randomUUID().slice(0, 6), s256 = await sha(u);
    await this.tx("readwrite", (s, sai, falha) => { s.get("atual").onsuccess = e => {
      const atual = e.target.result; if ((atual?.id || null) !== esperado) return falha({ code: "mudou", atual });
      const { antigas = [], ...ant } = atual || {}, todas = atual ? [ant, ...antigas] : [], ficam = semAntigas ? [] : todas.slice(0, GUARDAR);
      todas.slice(ficam.length).forEach(v => s.delete("b/" + v.id));
      s.put(u, "b/" + id); s.put({ id, bytes: u.length, sha: s256, em: new Date().toISOString(), antigas: ficam }, "atual");
    }; });
    return id;
  }
}

// ficha: o que este aparelho sabe sobre a rede. "sujo" = há mudança que a rede ainda não guardou.
let guarda, ficha = null, digital = null, haDigital = false, rede = null, jaVai, rodando = false, deNovo = false;
const hora = () => new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
const chaveDe = k => Math.floor((k.meta.keyChanged?.getTime() || 0) / 1000); // quando as palavras mudaram pela última vez
const gravarFicha = () => guarda.gravar("ficha", ficha);
const novaFicha = (codigo, mais) => { ficha = { codigo, eu, lado: 0, quando: 0, mexida: 0, sujo: true, vistos: {}, chave: 0, ...mais }; rede = new R.Rede(codigo); return gravarFicha(); };

const campo = (rot = "As 12 palavras do cofre", id = "senha") => [h("label", { htmlFor: id }, rot), h("textarea", { id, rows: 3, autocomplete: "off", autocapitalize: "none", spellcheck: false, placeholder: "Do seu papel, na ordem" }), h("p", { className: "soft sm", style: "margin-top:6px" }, "Bastam as 4 primeiras letras de cada uma.")];
// Cofres da versão 0.1 abrem com senha comum. Eles ganham palavras em "Trocar as palavras".
const ler = t => { const r = F.ler(t); return r.frase || !ficha || ficha.palavras ? r : { frase: t }; };

// As palavras definem o lugar na rede. Se elas mudaram, este aparelho passa para o lugar novo e deixa no antigo
// um último aviso, já trancado com as palavras novas, para os outros aparelhos virem junto.
async function alinhar(frase) {
  if (!F.ler(frase).frase) return; const codigo = F.codigoDe(frase); if (ficha.codigo === codigo) return;
  const { codigo: velho, eu: quem, lado, quando } = ficha; digital = null; await guarda.apagar("digital");
  await novaFicha(codigo, { palavras: true, chave: chaveDe(G.cofre), antigo: { codigo: velho, eu: quem, lado, quando } }); botaoDigital();
}

async function sincronizar() {
  if (!rede || !G.cofre) return; if (rodando) { deNovo = true; return; }
  rodando = true; const k = G.cofre, r0 = rede, f0 = ficha, segue = () => G.cofre === k && rede === r0;
  try {
    await G.fila; const { responderam, lista } = await r0.indices(); if (!segue()) return;
    if (!responderam) return estado("Salvo neste aparelho. Sem conexão com a rede agora.");
    let juntou = false; const minha = chaveDe(k);
    for (const i of lista) {
      if (i.eu === f0.eu || f0.vistos[i.eu] === i.id || i.chave < minha) continue;
      if (i.chave > minha) return pedirPalavrasNovas(i);
      const u = await r0.baixar(i); if (!u) continue; let o; try { o = await abrirBytes(u, k.credentials); } catch { continue; }
      await G.fila; if (!segue()) return; k.merge(o); f0.vistos[i.eu] = i.id; juntou = true;
    }
    if (juntou) { desenhar(); if (!await salvar(false, true) || !segue()) return; await gravarFicha(); toast("Chegaram mudanças de outro aparelho."); }
    // Publica o que mudou aqui, ou publica de novo se os servidores perderam a cópia deste aparelho.
    if (f0.sujo || f0.antigo || (responderam > 1 && !lista.some(i => i.eu === f0.eu))) {
      const v = await guarda.indice(), u = await guarda.baixar(v), m = f0.mexida; if (!segue()) return;
      if (u.length > R.MAX_REDE) return estado("Salvo só neste aparelho. Passou de 300 KB, o limite da rede. Baixe uma cópia.");
      const mandar = async (r, f) => {
        const lado = 1 - f.lado, x = await r.publicar(u, { id: v.id, sha: v.sha, em: v.em, chave: minha }, f.eu, lado, f.quando);
        if (x.guardaram) { f.lado = lado; f.quando = x.quando; } return x.guardaram >= Math.min(2, r.relays.length);
      };
      const foi = await mandar(r0, f0); if (!segue()) return;
      if (foi && f0.mexida === m) f0.sujo = false;
      if (foi && f0.antigo && await mandar(new R.Rede(f0.antigo.codigo), f0.antigo)) delete f0.antigo;
      if (!segue()) return; await gravarFicha(); if (!foi) return estado("Salvo neste aparelho. A rede ainda não guardou a cópia.");
    }
    if (!G.pendente) estado(f0.sujo ? "Salvo neste aparelho. Enviando…" : "Salvo aqui e na rede às " + hora());
  } catch { if (segue()) estado("Salvo neste aparelho. Não deu para sincronizar agora."); }
  finally { rodando = false; if (deNovo || (rede && rede !== r0)) { deNovo = false; setTimeout(sincronizar, 500); } }
}

// As palavras foram trocadas em outro aparelho: abre a versão de lá com as novas e junta o que só existe aqui.
function pedirPalavrasNovas(i) {
  if ($("dlg").open) return; const r0 = rede; estado("Faltam as palavras novas para sincronizar.");
  pedir("As palavras foram trocadas", "Outro aparelho trocou as palavras deste cofre. Digite as novas para juntar tudo.", "As palavras novas", async frase => {
    const u = await r0.baixar(i); if (!u) throw { code: "sem-servidor" }; const n = await abrirBytes(u, frase); await G.fila; if (!G.cofre) return;
    n.merge(G.cofre); G.cofre = n; ficha.vistos[i.eu] = i.id; $("dlg").close(); desenhar(); await salvar(true); await alinhar(frase); oferecerDigital(frase);
  }, { le: F.ler, cancelar: "Agora não" });
}
// Janela que pede as palavras. "fazer" recebe a frase conferida e devolve um texto se algo não serve.
function pedir(titulo, texto, rotulo, fazer, { le = ler, cancelar = "Cancelar", comDigital } = {}) {
  const er = h("p", { className: "erro", role: "alert" }), b = h("button", { className: "b" }, "Continuar");
  const tenta = async f => { er.textContent = ""; b.disabled = true; await tela(); try { er.textContent = await fazer(f) || ""; } catch (e) { er.textContent = erro(e); } b.disabled = false; };
  janela(h("h2", { id: "dt" }, titulo), h("p", { style: "margin-top:8px" }, texto), h("form", { onsubmit: e => { e.preventDefault(); const { frase, m } = le($("pal").value); if (m) er.textContent = m; else tenta(frase); } }, campo(rotulo, "pal"), er,
    h("div", { className: "btns" }, b, comDigital && digital && h("button", { type: "button", className: "b lt", onclick: async () => { let f; try { f = await D.abrir(digital); } catch { return er.textContent = "A digital não abriu. Use as palavras."; } tenta(f); } }, "Usar a digital"), fechar(cancelar))));
}

// ---- Sortear, copiar no papel e conferir ----
function telaPalavras(naPorta, titulo, texto, botao, fim) {
  const por = (t, ...x) => naPorta ? passo(h("h1", null, t), ...x) : janela(h("h2", { id: "dt" }, t), ...x), forte = naPorta ? "b sun" : "b";
  let frase = ""; const sortear = () => { frase = F.sortear(); mostrar(); }, voltar = () => naPorta ? h("button", { type: "button", className: "b lt", onclick: telaInicial }, "Voltar") : fechar("Cancelar");
  const misturar = () => {
    const er = h("p", { className: "erro", role: "alert" }), b = h("button", { className: forte, disabled: true, onclick: () => { try { s.misturar(); sortear(); } catch (e) { er.textContent = erro(e); } } }, "Sortear as 12 palavras"), s = areaDaSorte(() => b.disabled = false);
    por("Misture a sorte", h("p", { style: "margin-top:8px" }, "Seus rabiscos entram no sorteio junto com o gerador seguro do aparelho. Assim, as palavras não dependem de uma fonte só."), ...s.no, er, h("div", { className: "btns" }, b, voltar()));
  };
  const mostrar = () => por(titulo, h("p", { style: "margin-top:8px" }, texto), h("ol", { className: "pal" }, frase.split(" ").map((x, i) => h("li", null, h("span", null, String(i + 1)), h("b", null, x)))),
    h("p", { className: "soft sm", style: "margin-top:12px" }, "Só no papel: sem foto, sem print e sem mandar por mensagem. São palavras novas, só deste cofre. Se perder o papel, ninguém consegue recuperar."),
    h("div", { className: "btns" }, h("button", { className: forte, onclick: conferir }, "Já copiei"), h("button", { className: "b lt", onclick: sortear }, "Sortear outras"), voltar()));
  const conferir = () => {
    const w = frase.split(" "), quais = new Set(); while (quais.size < 3) quais.add(sorteio(12));
    const ns = [...quais].sort((a, b) => a - b), er = h("p", { className: "erro", role: "alert" }), b = h("button", { className: forte }, botao);
    por("Confira no papel", h("form", { onsubmit: async e => {
      e.preventDefault(); er.textContent = ""; const ruim = ns.find(i => sim($("w" + i).value.trim()) !== sim(w[i])); if (ruim != null) return er.textContent = `A palavra ${ruim + 1} não confere. Olhe no papel.`;
      b.disabled = true; b.textContent = "Trancando…"; await tela(); try { await fim(frase); } catch (x) { er.textContent = erro(x); b.disabled = false; b.textContent = botao; }
    } }, ns.map(i => [h("label", { htmlFor: "w" + i }, "Palavra " + (i + 1)), h("input", { id: "w" + i, autocomplete: "off", autocapitalize: "none", spellcheck: false })]), er,
    h("div", { className: "btns" }, b, h("button", { type: "button", className: "b lt", onclick: mostrar }, "Ver as palavras de novo"))));
  };
  misturar();
}
async function comecar(k, frase) { await novaFicha(F.codigoDe(frase), { palavras: true, chave: chaveDe(k) }); G.cofre = k; G.versao = null; entrar(); salvar(); oferecerDigital(frase); }
async function porPalavras(k, frase) { const antes = chaveDe(k); await k.credentials.setPassword(K.ProtectedValue.fromString(frase)); k.meta.keyChanged = new Date(Math.max(Date.now(), (antes + 1) * 1000)); reforcar(k); }
const telaCriar = () => telaPalavras(true, "Copie estas palavras", "Elas abrem o cofre em qualquer aparelho. Escreva no papel, na ordem.", "Criar cofre", f => comecar(criar(f), f));
function trocar() {
  pedir("Trocar as palavras", "Primeiro, confirme que é você.", ficha.palavras ? "As 12 palavras de agora" : "A senha de agora", async f => {
    const a = new K.Credentials(K.ProtectedValue.fromString(f.normalize("NFC"))); await a.ready; if (a.passwordHash.toBase64() !== G.cofre?.credentials.passwordHash.toBase64()) return "Não é a chave deste cofre. Confira no papel.";
    telaPalavras(false, "Palavras novas", "Copie no papel, na ordem. As antigas ainda abrem as cópias que você já baixou.", "Trocar", async n => {
      await G.fila; const k = G.cofre; if (!k) return; await porPalavras(k, n); $("dlg").close(); if (!await salvar(true)) return;
      await alinhar(n); toast("Palavras trocadas. Nos outros aparelhos, digite as novas."); oferecerDigital(n);
    });
  }, { comDigital: true });
}

// ---- Digital ----
const botaoDigital = () => { $("digital").hidden = !digital && !haDigital; $("digital").textContent = digital ? "Tirar a digital" : "Abrir com a digital"; };
function oferecerDigital(frase, pediu) {
  if (!haDigital || digital || (ficha.semDigital && !pediu) || !F.ler(frase).frase) return;
  const er = h("p", { className: "erro", role: "alert" }), b = h("button", { className: "b", onclick: async () => {
    er.textContent = ""; b.disabled = true;
    try { const d = await D.ligar(frase); await guarda.gravar("digital", d); digital = d; botaoDigital(); $("dlg").close(); toast("Pronto. Da próxima vez, abra com a digital."); }
    catch (e) { er.textContent = e?.code === "sem-prf" ? "Este aparelho não consegue trancar com a digital. Continue com as palavras." : "Não deu certo. Tente de novo ou continue com as palavras."; b.disabled = false; }
  } }, "Ligar a digital");
  janela(h("h2", { id: "dt" }, "Abrir com a digital?"), h("p", { style: "margin-top:8px" }, "Neste aparelho, você entra com a digital, o rosto ou o PIN da tela, sem digitar as palavras. Só ligue se ele for só seu."),
    h("p", { className: "soft sm", style: "margin-top:10px" }, "Guarde o papel mesmo assim: a digital só vale neste aparelho."), er,
    h("div", { className: "btns" }, b, h("button", { className: "b lt", onclick: () => { ficha.semDigital = true; gravarFicha(); $("dlg").close(); } }, "Agora não")));
}
function telaDigital(abrirCom, digitar) {
  formulario("Seu cofre", h("p", { className: "soft" }, "Trancado neste aparelho."), "Abrir com a digital", async () => { let f; try { f = await D.abrir(digital); } catch { return "A digital não abriu. Tente de novo ou use as palavras."; } await abrirCom(f); }, digitar, "Usar as palavras");
}
async function mudarDigital() {
  if (digital) { digital = null; await guarda.apagar("digital"); botaoDigital(); return toast("Tirei. Neste aparelho, abra com as palavras."); }
  if (!ficha.palavras) return toast("Este cofre ainda usa senha. Toque antes em Trocar as palavras.");
  pedir("Abrir com a digital", "Digite as palavras uma última vez.", undefined, f => { if (F.codigoDe(f) !== ficha.codigo) return "Essas não são as palavras deste cofre."; oferecerDigital(f, true); });
}

function telaLigar() {
  formulario("Ligar este aparelho", campo(), "Ligar", async () => {
    const { frase, m } = F.ler($("senha").value); if (m) return m; const codigo = F.codigoDe(frase);
    const n = new R.Rede(codigo), { responderam, lista } = await n.indices(); if (!lista.length) throw { code: responderam ? "nada" : "sem-servidor" };
    lista.sort((a, b) => b.chave - a.chave || (a.em < b.em ? 1 : -1)); let k = null; const vistos = {};
    for (const i of lista.filter(i => i.chave === lista[0].chave)) {
      const u = await n.baixar(i); if (!u) continue; let o;
      try { o = await abrirBytes(u, k ? k.credentials : frase); } catch (e) { if (e?.code === K.Consts.ErrorCodes.InvalidKey) return "Estas palavras foram trocadas em outro aparelho. Use as novas."; throw e; }
      if (k) k.merge(o); else k = o; vistos[i.eu] = i.id;
    }
    if (!k) throw { code: "sem-servidor" };
    await novaFicha(codigo, { palavras: true, sujo: false, vistos, chave: chaveDe(k) }); G.cofre = k; G.versao = null; entrar(); salvar(false, true); oferecerDigital(frase);
  }, telaInicial);
}
function comoLigar() {
  janela(h("h2", { id: "dt" }, "Ligar outro aparelho"), h("p", { style: "margin-top:8px" }, ficha.palavras ? "No outro aparelho, abra este mesmo endereço, toque em Ligar este aparelho e digite as 12 palavras do seu papel." : "Este cofre ainda usa senha. Toque antes em Trocar as palavras."), h("div", { className: "btns" }, fechar()));
}
function tirarDaqui() {
  const b = h("button", { className: "b lt per", onclick: async () => { if (!b.dataset.ok) { b.dataset.ok = 1; b.textContent = "Tirar mesmo"; return; } await G.fila; await guarda.apagarTudo(); ficha = rede = digital = null; trancar("O cofre saiu deste aparelho."); } }, "Tirar daqui");
  janela(h("h2", { id: "dt" }, "Tirar o cofre deste aparelho"), h("p", { style: "margin-top:8px" }, ficha.sujo ? "Atenção: há mudanças que a rede ainda não guardou. Baixe uma cópia antes, ou elas se perdem." : "Para voltar, você vai precisar das palavras do papel, ou de uma cópia baixada."), h("div", { className: "btns" }, b, fechar("Cancelar")));
}

return {
  telaLigar, telaCriar, telaDigital, campo, ler, alinhar, trocar, oferecerDigital, temDigital: () => !!digital,
  async iniciar() {
    guarda = await Aparelho.abrir(); ficha = await guarda.ler("ficha") || null; if (ficha) rede = new R.Rede(ficha.codigo);
    $("ligar").hidden = $("tirar").hidden = false; $("ligar").onclick = comoLigar; $("trocar").textContent = "Trocar as palavras"; $("digital").onclick = mudarDigital;
    digital = await guarda.ler("digital") || null; botaoDigital(); D.existe().then(x => { haDigital = x; botaoDigital(); });
    $("tirar").onclick = tirarDaqui;
    addEventListener("online", sincronizar); document.addEventListener("visibilitychange", () => { if (!document.hidden) setTimeout(sincronizar, 300); }); setInterval(() => { if (!document.hidden) sincronizar(); }, 60e3);
    navigator.serviceWorker?.register("sw.js").catch(() => {});
    return guarda;
  },
  // Arquivo de fora: se já abre com palavras, elas continuam. Se abre com senha comum, ganha palavras novas.
  async trouxe(k, frase) { if (frase) return comecar(k, frase); telaPalavras(true, "Copie estas palavras", "Aqui na casa, elas ficam no lugar da senha. O arquivo que você já tem continua com a senha antiga.", "Guardar na casa", async f => { await porPalavras(k, f); await comecar(k, f); }); },
  entrou() { setTimeout(sincronizar, 1500); },
  async salvou(k, interno) { if (interno) return; ficha.sujo = true; ficha.mexida++; ficha.chave = chaveDe(k); await gravarFicha(); clearTimeout(jaVai); jaVai = setTimeout(sincronizar, 1200); },
  // Na porta, as palavras não abriram a versão daqui: talvez tenham sido trocadas em outro aparelho.
  async tentarSenhaNova(v, senha) {
    if (!rede) return false; const { lista } = await rede.indices();
    for (const i of lista.filter(i => i.eu !== ficha.eu && i.chave > ficha.chave).sort((a, b) => b.chave - a.chave)) {
      const u = await rede.baixar(i); if (!u) continue; let n; try { n = await abrirBytes(u, senha); } catch { continue; }
      G.cofre = n; G.versao = v.id; const tinha = ficha.sujo; ficha.vistos[i.eu] = i.id; setTimeout(() => salvar(), 700);
      if (tinha) setTimeout(() => toast("O que só existia aqui ficou em “versão anterior”, com as palavras antigas."), 1200); return true;
    }
    return false;
  },
};
};
