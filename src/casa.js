"use strict";
// A casa: guarda o cofre neste aparelho e sincroniza a cópia trancada com os outros. Só entra na versão com endereço próprio.
// Usa as funções de cofre.js, recebidas em "c", e nunca toca no conteúdo aberto fora delas.
globalThis.CofreCasa = c => {
const { R, K, h, $, eu, sha, erro, abrirBytes, estado, toast, desenhar, salvar, formulario, campoSenha, verSenha, janela, fechar, tela, trancar, entrar, telaInicial, G } = c;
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
let guarda, ficha = null, rede = null, jaVai, rodando = false, deNovo = false;
const hora = () => new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
const chaveDe = k => Math.floor((k.meta.keyChanged?.getTime() || 0) / 1000); // quando a senha mudou pela última vez
const gravarFicha = () => guarda.gravar("ficha", ficha);
const novaFicha = (codigo, mais) => { ficha = { codigo, eu, lado: 0, quando: 0, mexida: 0, sujo: true, vistos: {}, chave: 0, ...mais }; rede = new R.Rede(codigo); return gravarFicha(); };

async function sincronizar() {
  if (!rede || !G.cofre) return; if (rodando) { deNovo = true; return; }
  rodando = true; const k = G.cofre;
  try {
    await G.fila; const { responderam, lista } = await rede.indices(); if (G.cofre !== k) return;
    if (!responderam) return estado("Salvo neste aparelho. Sem conexão com a rede agora.");
    let juntou = false; const minha = chaveDe(k);
    for (const i of lista) {
      if (i.eu === ficha.eu || ficha.vistos[i.eu] === i.id || i.chave < minha) continue;
      if (i.chave > minha) return pedirSenhaNova(i);
      const u = await rede.baixar(i); if (!u) continue; let o; try { o = await abrirBytes(u, k.credentials); } catch { continue; }
      await G.fila; if (G.cofre !== k) return; k.merge(o); ficha.vistos[i.eu] = i.id; juntou = true;
    }
    if (juntou) { desenhar(); if (!await salvar(false, true)) return; await gravarFicha(); toast("Chegaram mudanças de outro aparelho."); }
    // Publica o que mudou aqui, ou publica de novo se os servidores perderam a cópia deste aparelho.
    if (ficha.sujo || (responderam > 1 && !lista.some(i => i.eu === ficha.eu))) {
      const v = await guarda.indice(), u = await guarda.baixar(v), m = ficha.mexida; if (G.cofre !== k) return;
      if (u.length > R.MAX_REDE) return estado("Salvo só neste aparelho. Passou de 300 KB, o limite da rede. Baixe uma cópia.");
      const lado = 1 - ficha.lado, r = await rede.publicar(u, { id: v.id, sha: v.sha, em: v.em, chave: minha }, ficha.eu, lado, ficha.quando);
      if (r.guardaram) { ficha.lado = lado; ficha.quando = r.quando; }
      if (r.guardaram >= Math.min(2, rede.relays.length) && ficha.mexida === m) ficha.sujo = false;
      await gravarFicha(); if (r.guardaram < 2) return estado("Salvo neste aparelho. A rede ainda não guardou a cópia.");
    }
    if (G.cofre === k && !G.pendente) estado(ficha.sujo ? "Salvo neste aparelho. Enviando…" : "Salvo aqui e na rede às " + hora());
  } catch { if (G.cofre === k) estado("Salvo neste aparelho. Não deu para sincronizar agora."); }
  finally { rodando = false; if (deNovo) { deNovo = false; setTimeout(sincronizar, 500); } }
}

// A senha foi trocada em outro aparelho: abre a versão de lá com a senha nova e junta o que só existe aqui.
function pedirSenhaNova(i) {
  if ($("dlg").open) return; const er = h("p", { className: "erro", role: "alert" }), b = h("button", { className: "b" }, "Continuar");
  estado("Falta a senha nova para sincronizar.");
  janela(h("h2", { id: "dt" }, "A senha foi trocada"), h("p", { style: "margin-top:8px" }, "Outro aparelho trocou a senha deste cofre. Digite a nova para juntar tudo."), h("form", { onsubmit: async x => {
    x.preventDefault(); er.textContent = ""; b.disabled = true; await tela();
    try { const u = await rede.baixar(i); if (!u) throw { code: "sem-servidor" }; const n = await abrirBytes(u, $("sn").value); await G.fila; if (!G.cofre) return; n.merge(G.cofre); G.cofre = n; ficha.vistos[i.eu] = i.id; $("dlg").close(); desenhar(); await salvar(true); }
    catch (e) { er.textContent = erro(e); b.disabled = false; }
  } }, campoSenha("sn", "Senha nova"), verSenha("sn"), er, h("div", { className: "btns" }, b, fechar("Agora não"))));
}
function telaLigar() {
  formulario("Ligar este aparelho", [h("p", null, "Use o código e a senha que estão no seu papel."), h("label", { htmlFor: "cod" }, "Código do cofre"), h("input", { id: "cod", className: "mono", autocomplete: "off", autocapitalize: "characters", spellcheck: false, placeholder: "7 grupos de 4" }), ...campoSenha("senha", "Senha do cofre"), verSenha("senha")], "Ligar", async () => {
    const codigo = R.lerCodigo($("cod").value); if (!codigo) return "O código não confere. São 7 grupos de 4 letras e números.";
    const n = new R.Rede(codigo), { responderam, lista } = await n.indices(); if (!lista.length) throw { code: responderam ? "nada" : "sem-servidor" };
    lista.sort((a, b) => b.chave - a.chave || (a.em < b.em ? 1 : -1)); let k = null; const vistos = {};
    for (const i of lista.filter(i => i.chave === lista[0].chave)) { const u = await n.baixar(i); if (!u) continue; const o = await abrirBytes(u, k ? k.credentials : $("senha").value); if (k) k.merge(o); else k = o; vistos[i.eu] = i.id; }
    if (!k) throw { code: "sem-servidor" };
    await novaFicha(codigo, { sujo: false, vistos, chave: chaveDe(k) }); G.cofre = k; G.versao = null; entrar(); salvar(false, true);
  }, telaInicial);
}
function mostrarCodigo(novo) {
  janela(h("h2", { id: "dt" }, novo ? "Copie o código no papel" : "Ligar outro aparelho"), h("p", { style: "margin-top:8px" }, novo ? "Escreva este código junto da senha. Com os dois você abre o cofre em outro aparelho, ou recupera se perder este." : "No outro aparelho, abra este mesmo endereço, toque em Ligar este aparelho e digite este código e a senha do cofre."),
    h("p", { className: "mono", id: "codigo" }, ficha.codigo), h("p", { className: "soft sm" }, "Sem print e sem mandar por mensagem. O código sozinho não abre o cofre: falta a senha."), h("div", { className: "btns" }, novo ? h("button", { className: "b", onclick: () => $("dlg").close() }, "Já copiei") : fechar()));
}
function tirarDaqui() {
  const b = h("button", { className: "b lt per", onclick: async () => { if (!b.dataset.ok) { b.dataset.ok = 1; b.textContent = "Tirar mesmo"; return; } await G.fila; await guarda.apagarTudo(); ficha = rede = null; trancar("O cofre saiu deste aparelho."); } }, "Tirar daqui");
  janela(h("h2", { id: "dt" }, "Tirar o cofre deste aparelho"), h("p", { style: "margin-top:8px" }, ficha.sujo ? "Atenção: há mudanças que a rede ainda não guardou. Baixe uma cópia antes, ou elas se perdem." : "Para voltar, você vai precisar do código e da senha, ou de uma cópia baixada."), h("div", { className: "btns" }, b, fechar("Cancelar")));
}

return {
  telaLigar,
  async iniciar() {
    guarda = await Aparelho.abrir(); ficha = await guarda.ler("ficha") || null; if (ficha) rede = new R.Rede(ficha.codigo);
    $("ligar").hidden = $("tirar").hidden = false; $("ligar").onclick = () => mostrarCodigo(false); $("tirar").onclick = tirarDaqui;
    addEventListener("online", sincronizar); document.addEventListener("visibilitychange", () => { if (!document.hidden) setTimeout(sincronizar, 300); }); setInterval(() => { if (!document.hidden) sincronizar(); }, 60e3);
    navigator.serviceWorker?.register("sw.js").catch(() => {});
    return guarda;
  },
  // Cofre criado ou trazido de um arquivo: ganha um código novo.
  async novo() { await novaFicha(R.novoCodigo(), { chave: chaveDe(G.cofre) }); },
  mostrarCodigo, entrou() { setTimeout(sincronizar, 1500); },
  async salvou(k, interno) { if (interno) return; ficha.sujo = true; ficha.mexida++; ficha.chave = chaveDe(k); await gravarFicha(); clearTimeout(jaVai); jaVai = setTimeout(sincronizar, 1200); },
  // Na porta, a senha não abriu a versão daqui: talvez ela tenha sido trocada em outro aparelho.
  async tentarSenhaNova(v, senha) {
    if (!rede) return false; const { lista } = await rede.indices();
    for (const i of lista.filter(i => i.eu !== ficha.eu && i.chave > ficha.chave).sort((a, b) => b.chave - a.chave)) {
      const u = await rede.baixar(i); if (!u) continue; let n; try { n = await abrirBytes(u, senha); } catch { continue; }
      G.cofre = n; G.versao = v.id; const tinha = ficha.sujo; ficha.vistos[i.eu] = i.id; setTimeout(() => salvar(), 700);
      if (tinha) setTimeout(() => toast("O que só existia aqui ficou em “versão anterior”, com a senha antiga."), 1200); return true;
    }
    return false;
  },
};
};
