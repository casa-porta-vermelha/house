// A digital (ou o rosto, ou o PIN do aparelho) guarda as palavras trancadas só neste aparelho.
// A passkey devolve um segredo (PRF) que só sai depois da digital. Esse segredo tranca as palavras.
const sorte = n => crypto.getRandomValues(new Uint8Array(n)), utf8 = s => new TextEncoder().encode(s);
async function chave(bruto) {
  const b = await crypto.subtle.importKey("raw", bruto, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: utf8("cofre-digital-1") }, b, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
const prf = c => c.getClientExtensionResults().prf?.results?.first || null;
const pedir = async (id, sal) => prf(await navigator.credentials.get({ publicKey: { challenge: sorte(32), rpId: location.hostname, allowCredentials: [{ type: "public-key", id }], userVerification: "required", timeout: 120000, extensions: { prf: { eval: { first: sal } } } } }));
export async function existe() { try { return !!window.PublicKeyCredential && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(); } catch { return false; } }
export async function ligar(frase) {
  const sal = sorte(32), c = await navigator.credentials.create({ publicKey: {
    challenge: sorte(32), rp: { name: "Casa da porta vermelha", id: location.hostname }, user: { id: sorte(16), name: "Cofre", displayName: "Cofre" },
    pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
    authenticatorSelection: { authenticatorAttachment: "platform", residentKey: "preferred", userVerification: "required" }, timeout: 120000, extensions: { prf: { eval: { first: sal } } } } });
  const bruto = prf(c) || (c.getClientExtensionResults().prf?.enabled ? await pedir(c.rawId, sal) : null); if (!bruto) throw { code: "sem-prf" };
  const iv = sorte(12); return { cred: new Uint8Array(c.rawId), sal, iv, d: new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await chave(bruto), utf8(frase))) };
}
export async function abrir(t) { const b = await pedir(t.cred, t.sal); if (!b) throw { code: "sem-prf" }; return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: t.iv }, await chave(b), t.d)); }
