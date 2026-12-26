// Gera dist/index.html + dist/biblioteca.js (para hospedar) e dist/cofre-offline.html (um arquivo só).
import { build } from "esbuild";
import { readFileSync as ler, writeFileSync as gravar, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";

const trocar = (s, de, por) => { if (s.split(de).length !== 2) throw new Error("remendo não encaixou: " + de.slice(0, 60)); return s.replace(de, () => por); };

const ajustes = {
  name: "ajustes",
  setup(b) {
    // No navegador a biblioteca usa o leitor de XML e a criptografia do próprio navegador.
    // Estes dois módulos só serviriam fora dele, então ficam de fora do pacote.
    b.onResolve({ filter: /^(crypto|@xmldom\/xmldom)$/ }, a => ({ path: a.path, namespace: "vazio" }));
    b.onLoad({ filter: /.*/, namespace: "vazio" }, () => ({ contents: "module.exports = {};", loader: "js" }));
    // Os sorteios da biblioteca (sementes e travas do arquivo) passam pelas mesmas fontes do resto do cofre.
    b.onLoad({ filter: /kdbxweb\/lib\/crypto\/crypto-engine\.ts$/ }, a => ({ loader: "ts", contents: 'import { bytes as sorteDoCofre } from "' + process.cwd().replaceAll("\\", "/") + '/src/acaso.js";\n' + trocar(ler(a.path, "utf8"),
      "    if (global.crypto?.subtle) {\n        return safeRandomWeb(len);\n    } else {\n        return new Uint8Array(nodeCrypto.randomBytes(len));\n    }", "    return sorteDoCofre(len);") }));
    // Correção: a kdbxweb não confere a assinatura do bloco final, então não notaria um arquivo cortado.
    b.onLoad({ filter: /kdbxweb\/lib\/crypto\/hmac-block-transform\.ts$/ }, a => ({
      loader: "ts",
      contents: trocar(trocar(ler(a.path, "utf8"),
        `            } else {
                const ret = new Uint8Array(totalLength);
                let offset = 0;
                for (let i = 0; i < buffers.length; i++) {
                    ret.set(new Uint8Array(buffers[i]), offset);
                    offset += buffers[i].byteLength;
                }
                return Promise.resolve(ret.buffer);
            }`,
        `            } else {
                return getBlockHmac(key, blockIndex, 0, new ArrayBuffer(0)).then((finalHash) => {
                    if (!arrayBufferEquals(finalHash, blockHash)) {
                        throw new KdbxError(ErrorCodes.FileCorrupt, 'invalid final block');
                    }
                    const ret = new Uint8Array(totalLength);
                    let offset = 0;
                    for (let i = 0; i < buffers.length; i++) {
                        ret.set(new Uint8Array(buffers[i]), offset);
                        offset += buffers[i].byteLength;
                    }
                    return ret.buffer;
                });
            }`),
        "import { Int64 }", "/* alterado: confere o bloco final */ import { Int64 }"),
    }));
  },
};

const r = await build({
  entryPoints: ["src/biblioteca.js"], bundle: true, format: "iife", target: "es2020", write: false,
  minify: true, legalComments: "none", define: { global: "globalThis" }, plugins: [ajustes], logLevel: "warning",
});
const licenca = p => ler(`node_modules/${p}/LICENSE`, "utf8").trim();
const aviso = "/*\nkdbxweb 2.1.1 (com duas mudanças, veja build.mjs), hash-wasm 4.13.0, fflate 0.8.2, listas de palavras de @scure/bip39, @noble/curves e @noble/hashes.\nTodas com licença MIT:\n\n" +
  ["kdbxweb", "hash-wasm", "fflate", "@scure/bip39", "@noble/curves", "@noble/hashes"].map(p => p + "\n" + licenca(p)).join("\n\n").replaceAll("*/", "* /") + "\n*/\n";
const lib = aviso + r.outputFiles[0].text;

const fonte = p => ler("node_modules/" + p).toString("base64");
const fontes = `@font-face{font-family:Gabarito;font-weight:800;src:url(data:font/woff2;base64,${fonte("@fontsource/gabarito/files/gabarito-latin-800-normal.woff2")}) format("woff2")}
@font-face{font-family:Figtree;font-weight:300 900;src:url(data:font/woff2;base64,${fonte("@fontsource-variable/figtree/files/figtree-latin-wght-normal.woff2")}) format("woff2")}`;

const html = ler("src/index.html", "utf8");
mkdirSync("dist", { recursive: true });
gravar("dist/biblioteca.js", lib);
gravar("dist/cofre.js", ler("src/cofre.js", "utf8"));
gravar("dist/index.html", trocar(html, "/*FONTES*/", fontes));

// Versão de um arquivo só: a política abaixo proíbe a página de falar com qualquer servidor.
if (/<\/script/i.test(lib)) throw new Error("a biblioteca fecharia a tag");
const h = s => "'sha256-" + createHash("sha256").update(s).digest("base64") + "'";
let um = trocar(trocar(trocar(html, "/*FONTES*/", fontes), '<script src="biblioteca.js"></script>', "<script>" + lib + "</script>"), '<script src="cofre.js"></script>', "<script>" + ler("src/cofre.js", "utf8") + "</script>");
const partes = [...um.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => h(m[1]));
um = trocar(um, '<meta charset="utf-8">', `<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${partes.join(" ")} 'wasm-unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'">`);
gravar("dist/cofre-offline.html", um);

// Casa (endereço próprio): porta vermelha, e uma política que só deixa falar com os servidores da lista.
const { RELAYS } = await import("./src/config.js"), site = process.env.SITE || "dist/casa", dir = "src/";
const cores = { "#1c5fa8": "#b93f26", "#174f8d": "#9c321d", "#0f3a6b": "#6f2010", "#2a70bd": "#cf5a3c", "#205fa5": "#a93822", "#174a85": "#7d2715" };
const js = ler(dir + "cofre.js", "utf8"), jsCasa = ler(dir + "casa.js", "utf8"), sw = ler(dir + "sw.js", "utf8"), v = createHash("sha256").update(lib + js + jsCasa + sw + html).digest("hex").slice(0, 10);
let casa = trocar(html, "/*FONTES*/", fontes).replace(/<svg viewBox="0 0 400 330"[\s\S]*?<\/svg>/, m => m.replace(/#[0-9a-f]{6}/g, c => cores[c] || c));
casa = trocar(casa, '<meta charset="utf-8">', `<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'unsafe-inline'; img-src 'self' data: blob:; font-src data:; manifest-src 'self'; worker-src 'self'; connect-src 'self' ${process.env.TESTE_RELAYS || RELAYS.join(" ")}; form-action 'none'; base-uri 'none'">`);
casa = trocar(casa, casa.match(/<title>.*?<\/title>\n<meta name="claude:search"[^>]*>/)[0], '<title>Casa da porta vermelha</title>\n<meta name="robots" content="noindex,nofollow"><meta name="theme-color" content="#0e5263">\n<link rel="manifest" href="manifest.webmanifest"><link rel="icon" href="icone-192.png"><link rel="apple-touch-icon" href="icone-192.png">');
casa = trocar(casa, '<script src="biblioteca.js"></script>\n<script src="cofre.js"></script>', ["biblioteca", "casa", "cofre"].map(n => `<script src="${n}.js?v=${v}"></script>`).join("\n"));
mkdirSync(site, { recursive: true });
for (const [n, t] of Object.entries({ "index.html": casa, "biblioteca.js": lib, "cofre.js": js, "casa.js": jsCasa, "sw.js": sw.replaceAll("VERSAO", v),
  "manifest.webmanifest": JSON.stringify({ name: "Casa da porta vermelha", short_name: "Casa", lang: "pt-BR", start_url: "./", scope: "./", display: "standalone", background_color: "#0e5263", theme_color: "#0e5263", icons: [192, 512].map(n => ({ src: `icone-${n}.png`, sizes: `${n}x${n}`, type: "image/png", purpose: "any" })) }) })) gravar(site + "/" + n, t);
for (const n of [192, 512]) gravar(`${site}/icone-${n}.png`, ler(`src/icones/icone-${n}.png`));
console.log("biblioteca", (lib.length / 1024 | 0) + " KB", "| offline", (um.length / 1024 | 0) + " KB");
