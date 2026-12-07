#!/usr/bin/env node
// Escanea un proyecto y saca su grafo real de dependencias (sin IA, sin dependencias externas).
// Uso: node escanear.mjs [carpeta-del-proyecto]
// Escribe .mapa/grafo.json (todo) y .mapa/resumen.md (lo justo para que Claude lo lea).
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execSync } from "node:child_process";

const RAIZ = path.resolve(process.argv[2] || ".");
const SALIDA = path.join(RAIZ, ".mapa");
const IGNORAR = new Set(["node_modules", ".git", ".next", ".nuxt", ".svelte-kit", "dist", "build", "out", ".output",
  ".venv", "venv", "env", "__pycache__", ".mapa", "coverage", ".turbo", ".vercel", ".cache", "vendor", "target",
  ".idea", ".vscode", "public", "static", "assets", ".expo", "android", "ios", "migrations"]);
const EXT_JS = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".vue", ".svelte", ".astro"];
const EXT_PY = [".py"];
const EXTS = new Set([...EXT_JS, ...EXT_PY]);
const MAX_ARCHIVOS = 4000;
const LINEAS_GRANDE = 300;

const rel = (p) => path.relative(RAIZ, p).split(path.sep).join("/");

// ---------- 1. recorrer archivos ----------
const archivos = [];
(function recorrer(dir) {
  let entradas;
  try { entradas = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entradas) {
    if (archivos.length >= MAX_ARCHIVOS) return;
    if (e.name.startsWith(".") && e.name !== ".github") { if (e.isDirectory()) continue; }
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (!IGNORAR.has(e.name)) recorrer(p); }
    else if (EXTS.has(path.extname(e.name)) && !/\.d\.ts$|\.min\.js$/.test(e.name)) archivos.push(p);
  }
})(RAIZ);

const info = new Map(); // ruta relativa -> datos
for (const abs of archivos) {
  let texto = "";
  try { texto = fs.readFileSync(abs, "utf8"); } catch { continue; }
  if (texto.length > 600_000) continue; // generado o empaquetado
  const r = rel(abs);
  info.set(r, { ruta: r, abs, texto, lineas: texto.split("\n").length, py: abs.endsWith(".py"), importa: new Set(), usadoPor: new Set(), externos: new Set() });
}

// ---------- 2. subproyectos y alias de tsconfig/jsconfig ----------
// Un repo puede tener varias apps (app/, web/, api/…), cada una con su package.json y sus alias.
const paquetes = new Set([RAIZ]);
for (const abs of archivos) {
  let d = path.dirname(abs);
  while (d.startsWith(RAIZ) && d !== RAIZ) {
    if (["package.json", "tsconfig.json", "jsconfig.json", "pyproject.toml"].some((x) => fs.existsSync(path.join(d, x)))) { paquetes.add(d); break; }
    d = path.dirname(d);
  }
}
const paqueteDe = (abs) => [...paquetes].filter((p) => abs.startsWith(p + path.sep) || abs === p).sort((a, b) => b.length - a.length)[0] || RAIZ;
const aliasCache = new Map();
function aliasDe(dirPaquete) {
  if (aliasCache.has(dirPaquete)) return aliasCache.get(dirPaquete);
  const alias = []; // [prefijo, [destinos absolutos]]
  for (const cfg of ["tsconfig.json", "jsconfig.json"]) {
    const f = path.join(dirPaquete, cfg);
    if (!fs.existsSync(f)) continue;
    try {
      const limpio = fs.readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"])\/\/.*$/gm, "$1").replace(/,(\s*[}\]])/g, "$1");
      const co = JSON.parse(limpio).compilerOptions || {};
      const base = path.join(dirPaquete, co.baseUrl || ".");
      for (const [k, v] of Object.entries(co.paths || {})) alias.push([k.replace(/\*$/, ""), v.map((d) => path.join(base, d.replace(/\*$/, "")))]);
    } catch { /* tsconfig raro: seguimos sin alias */ }
  }
  if (!alias.length) { // convenciones habituales
    const src = fs.existsSync(path.join(dirPaquete, "src")) ? path.join(dirPaquete, "src") : dirPaquete;
    alias.push(["@/", [src + path.sep]], ["~/", [src + path.sep]]);
  }
  aliasCache.set(dirPaquete, alias);
  return alias;
}

function resolverJS(desde, esp) {
  let bases = [];
  if (esp.startsWith(".")) bases = [path.resolve(path.dirname(desde), esp)];
  else {
    for (const [pre, destinos] of aliasDe(paqueteDe(desde))) if (esp.startsWith(pre)) { bases = destinos.map((d) => path.join(d, esp.slice(pre.length))); break; }
    if (!bases.length) return null;
  }
  for (const b of bases) {
    const candidatos = [b, ...EXT_JS.map((e) => b + e), ...EXT_JS.map((e) => path.join(b, "index" + e))];
    for (const c of candidatos) { const r = rel(c); if (info.has(r)) return r; }
    // import de .js que en realidad es .ts
    const sin = b.replace(/\.(js|jsx|mjs)$/, "");
    for (const e of [".ts", ".tsx"]) { const r = rel(sin + e); if (info.has(r)) return r; }
  }
  return null;
}
const raicesPy = [RAIZ, path.join(RAIZ, "src"), path.join(RAIZ, "app")];
function resolverPY(desde, modulo) {
  let bases = [];
  const m = modulo.match(/^(\.+)(.*)$/);
  if (m) {
    let dir = path.dirname(desde);
    for (let i = 1; i < m[1].length; i++) dir = path.dirname(dir);
    bases = [path.join(dir, ...m[2].split(".").filter(Boolean))];
  } else bases = raicesPy.map((r) => path.join(r, ...modulo.split(".")));
  for (const b of bases) for (const c of [b + ".py", path.join(b, "__init__.py")]) { const r = rel(c); if (info.has(r)) return r; }
  return null;
}
const paquete = (esp) => esp.startsWith("@") ? esp.split("/").slice(0, 2).join("/") : esp.split("/")[0];
const NUCLEO_NODE = new Set(["fs", "path", "os", "url", "crypto", "http", "https", "child_process", "util", "stream", "events", "zlib", "buffer", "net", "react", "react-dom", "next", "vue", "svelte"]);

// ---------- 3. imports ----------
const reJS = /(?:import|export)\s[^'"`;]*?from\s*['"]([^'"]+)['"]|import\s*['"]([^'"]+)['"]|require\(\s*['"]([^'"]+)['"]\s*\)|import\(\s*['"]([^'"]+)['"]\s*\)/g;
const rePY = /^\s*(?:from\s+([.\w]+)\s+import\s+([\w*, ()]+)|import\s+([\w., ]+))/gm;
for (const f of info.values()) {
  if (!f.py) {
    for (const m of f.texto.matchAll(reJS)) {
      const esp = m[1] || m[2] || m[3] || m[4];
      if (!esp) continue;
      const r = resolverJS(f.abs, esp);
      if (r && r !== f.ruta) f.importa.add(r);
      else if (!r && !esp.startsWith(".") && !aliasDe(paqueteDe(f.abs)).some(([p]) => esp.startsWith(p)) && !esp.startsWith("node:")) {
        const p = paquete(esp); if (!NUCLEO_NODE.has(p)) f.externos.add(p);
      }
    }
  } else {
    for (const m of f.texto.matchAll(rePY)) {
      const mods = m[1] ? [m[1]] : m[3].split(",").map((s) => s.trim().split(" ")[0]);
      for (const mod of mods) {
        let r = resolverPY(f.abs, mod);
        if (!r && m[1] && m[2]) for (const n of m[2].replace(/[()]/g, "").split(",")) { r = resolverPY(f.abs, `${mod}${mod.endsWith(".") ? "" : "."}${n.trim().split(" ")[0]}`); if (r) break; }
        if (r && r !== f.ruta) f.importa.add(r);
        else if (!r && !mod.startsWith(".")) f.externos.add(mod.split(".")[0]);
      }
    }
  }
}
for (const f of info.values()) for (const d of f.importa) info.get(d).usadoPor.add(f.ruta);

// ---------- 4. módulos ----------
const CONTENEDORES = new Set(["src", "app", "lib", "packages", "apps", "components", "pages", "server", "client", "backend", "frontend", "api", "routes", "features", "modules"]);
// Los paquetes que tienen código (sin contar la raíz) se usan como prefijo solo si hay más de uno.
const paquetesConCodigo = new Set([...info.values()].map((f) => paqueteDe(f.abs)));
const variosPaquetes = [...paquetesConCodigo].filter((p) => p !== RAIZ).length > 1;
function moduloDe(f, profundidad) {
  const pq = paqueteDe(f.abs);
  const prefijo = pq !== RAIZ && variosPaquetes ? rel(pq) + "/" : "";
  let segs = path.relative(pq, f.abs).split(path.sep);
  if (segs[0] === "src") segs = segs.slice(1);
  const dirs = segs.slice(0, -1);
  if (!dirs.length) return prefijo ? rel(pq) : "(raíz)";
  if (profundidad === 2 && CONTENEDORES.has(dirs[0]) && dirs.length >= 2) return prefijo + dirs.slice(0, 2).join("/");
  return prefijo + dirs[0];
}
let prof = 2;
const n = new Set([...info.values()].map((f) => moduloDe(f, 2))).size;
if (n > 28) prof = 1;
for (const f of info.values()) f.modulo = moduloDe(f, prof);

// ---------- 5. salud ----------
const esTest = (r) => /(\.|_)(test|spec)\.[a-z]+$|(^|\/)(__tests__|tests?)\/|(^|\/)test_[^/]+\.py$/.test(r);
const esConfig = (r) => /(^|\/)[^/]*\.config\.[a-z]+$|(^|\/)(next|vite|tailwind|postcss|eslint|jest|vitest|playwright|webpack|babel|svelte|nuxt|astro)\.[^/]*$|(^|\/)(setup|conftest|manage|wsgi|asgi|settings)\.py$/.test(r);
const esEntrada = (r) => /(^|\/)(page|layout|route|loading|error|not-found|template|default|middleware|instrumentation|global-error|sitemap|robots|manifest|opengraph-image)\.[jt]sx?$|(^|\/)\+(page|layout|server|error)(\.server)?\.[a-z]+$|(^|\/)(index|main|app|server|cli|__main__|worker)\.[a-z]+$|^pages\/|^src\/pages\/|(^|\/)scripts?\/|(^|\/)bin\//.test(r);

// archivos que se lanzan desde los "scripts" de algún package.json también son entradas
const enScripts = new Set();
for (const pq of paquetes) {
  try {
    const sc = Object.values(JSON.parse(fs.readFileSync(path.join(pq, "package.json"), "utf8")).scripts || {}).join(" ");
    for (const f of info.values()) if (paqueteDe(f.abs) === pq && sc.includes(path.relative(pq, f.abs).split(path.sep).join("/"))) enScripts.add(f.ruta);
  } catch {}
}
const grandes = [...info.values()].filter((f) => f.lineas > LINEAS_GRANDE && !esTest(f.ruta)).sort((a, b) => b.lineas - a.lineas).slice(0, 15).map((f) => ({ ruta: f.ruta, lineas: f.lineas }));
const sinUso = [...info.values()].filter((f) => !f.usadoPor.size && !esTest(f.ruta) && !esConfig(f.ruta) && !esEntrada(f.ruta) && !enScripts.has(f.ruta) && !f.py).map((f) => f.ruta).slice(0, 40);

const reSecreto = /\b(sk-(?:proj-|ant-)?[A-Za-z0-9_-]{24,}|sk_live_[A-Za-z0-9]{16,}|rk_live_[A-Za-z0-9]{16,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}|gh[pousr]_[A-Za-z0-9]{36,}|xox[bp]-[A-Za-z0-9-]{20,}|eyJhbGciOi[A-Za-z0-9_-]{30,}\.[A-Za-z0-9_-]{30,}\.[A-Za-z0-9_-]{20,})/;
const reEnvPublica = /\b(NEXT_PUBLIC|VITE|EXPO_PUBLIC|PUBLIC|REACT_APP)_[A-Z0-9_]*(SECRET|SERVICE_ROLE|PRIVATE|PASSWORD|OPENAI|ANTHROPIC|STRIPE_SECRET)[A-Z0-9_]*/;
const secretos = [];
for (const f of info.values()) {
  const lineas = f.texto.split("\n");
  lineas.forEach((l, i) => {
    const m = l.match(reSecreto);
    if (m) secretos.push({ ruta: f.ruta, linea: i + 1, tipo: "clave escrita en el código", muestra: m[1].slice(0, 8) + "…" });
    const e = l.match(reEnvPublica);
    if (e) secretos.push({ ruta: f.ruta, linea: i + 1, tipo: "variable secreta con prefijo público (llega al navegador)", muestra: e[0] });
  });
}
let envSubido = [];
try { envSubido = execSync("git ls-files", { cwd: RAIZ, stdio: ["ignore", "pipe", "ignore"] }).toString().split("\n").filter((l) => /(^|\/)\.env(\.[\w-]+)?$/.test(l) && !/\.(example|sample|template)$/.test(l)); } catch { /* sin git */ }

// duplicados: ventanas de 8 líneas significativas idénticas en archivos distintos
const VENT = 8;
const ventanas = new Map();
for (const f of info.values()) {
  if (esTest(f.ruta)) continue;
  const ls = f.texto.split("\n").map((l, i) => [l.trim(), i + 1]).filter(([l]) => l.length > 12 && !/^(import|from|export \{|\/\/|#|\*|\/\*|\}|\)|<\/)/.test(l));
  for (let i = 0; i + VENT <= ls.length; i += 2) {
    const h = crypto.createHash("md5").update(ls.slice(i, i + VENT).map((x) => x[0]).join("\n")).digest("hex");
    if (!ventanas.has(h)) ventanas.set(h, []);
    ventanas.get(h).push([f.ruta, ls[i][1]]);
  }
}
const pares = new Map();
for (const lugares of ventanas.values()) {
  const distintos = [...new Map(lugares.map((x) => [x[0], x])).values()];
  if (distintos.length < 2) continue;
  for (let i = 0; i < distintos.length; i++) for (let j = i + 1; j < distintos.length; j++) {
    const k = [distintos[i], distintos[j]].sort().map((x) => x[0]).join("|");
    const v = pares.get(k) || { a: distintos[i][0], b: distintos[j][0], lineaA: distintos[i][1], lineaB: distintos[j][1], bloques: 0 };
    v.bloques++; pares.set(k, v);
  }
}
const duplicados = [...pares.values()].sort((a, b) => b.bloques - a.bloques).slice(0, 12);

// módulos con o sin pruebas
const tests = [...info.values()].filter((f) => esTest(f.ruta));
const conTests = new Set();
for (const t of tests) { conTests.add(t.modulo); for (const d of t.importa) conTests.add(info.get(d).modulo); }

// ---------- 6. git ----------
let cambios = [];
try {
  const log = execSync('git log -n 40 --date=short --pretty=format:"@@%h|%ad|%an|%s" --name-only', { cwd: RAIZ, stdio: ["ignore", "pipe", "ignore"] }).toString();
  for (const bloque of log.split("@@").filter(Boolean)) {
    const [cab, ...fs_] = bloque.trim().split("\n");
    const [hash, fecha, autor, ...msg] = cab.split("|");
    const tocados = fs_.map((x) => x.trim()).filter(Boolean);
    const mods = [...new Set(tocados.filter((t) => info.has(t)).map((t) => info.get(t).modulo))];
    cambios.push({ hash, fecha, autor, mensaje: msg.join("|"), archivos: tocados.length, modulos: mods, lista: tocados.slice(0, 30) });
  }
} catch { /* sin git */ }

// ---------- 7. juntar ----------
const modulos = new Map();
for (const f of info.values()) {
  if (!modulos.has(f.modulo)) modulos.set(f.modulo, { id: f.modulo, archivos: [], lineas: 0, externos: new Set(), tests: false });
  const m = modulos.get(f.modulo);
  m.archivos.push(f.ruta); m.lineas += f.lineas; f.externos.forEach((e) => m.externos.add(e));
}
for (const m of modulos.values()) m.tests = conTests.has(m.id) || m.archivos.every(esTest);
const aristas = new Map();
for (const f of info.values()) for (const d of f.importa) {
  const a = f.modulo, b = info.get(d).modulo;
  if (a === b) continue;
  const k = a + "→" + b; aristas.set(k, (aristas.get(k) || 0) + 1);
}
const externos = {};
for (const m of modulos.values()) for (const e of m.externos) (externos[e] ||= []).push(m.id);

let nombre = path.basename(RAIZ);
try { nombre = JSON.parse(fs.readFileSync(path.join(RAIZ, "package.json"), "utf8")).name || nombre; } catch {}

const grafo = {
  proyecto: nombre,
  generado: new Date().toISOString(),
  totales: { archivos: info.size, lineas: [...info.values()].reduce((s, f) => s + f.lineas, 0), modulos: modulos.size, recortado: archivos.length >= MAX_ARCHIVOS },
  modulos: [...modulos.values()].map((m) => ({ ...m, externos: [...m.externos].sort() })).sort((a, b) => b.lineas - a.lineas),
  aristas: [...aristas].map(([k, peso]) => { const [de, a] = k.split("→"); return { de, a, peso }; }),
  archivos: [...info.values()].map((f) => ({ ruta: f.ruta, modulo: f.modulo, lineas: f.lineas, importa: [...f.importa], usadoPor: [...f.usadoPor], test: esTest(f.ruta) })),
  externos,
  salud: { grandes, sinUso, secretos: secretos.slice(0, 30), envSubido, duplicados, sinTests: [...modulos.values()].filter((m) => !m.tests).map((m) => m.id) },
  cambios,
};
fs.mkdirSync(SALIDA, { recursive: true });
fs.writeFileSync(path.join(SALIDA, "grafo.json"), JSON.stringify(grafo, null, 1));

// ---------- 8. resumen para Claude ----------
const L = [];
L.push(`# ${grafo.proyecto}: ${grafo.totales.archivos} archivos, ${grafo.totales.lineas} líneas, ${grafo.totales.modulos} módulos${grafo.totales.recortado ? " (RECORTADO: proyecto muy grande)" : ""}`, "");
L.push("## Módulos (id · líneas · archivos principales)");
for (const m of grafo.modulos) {
  const top = m.archivos.map((r) => info.get(r)).sort((a, b) => b.usadoPor.size - a.usadoPor.size || b.lineas - a.lineas).slice(0, 6).map((f) => f.ruta.split("/").pop());
  L.push(`- \`${m.id}\` · ${m.lineas} lín · ${m.archivos.length} arch: ${top.join(", ")}${m.externos.length ? ` · usa: ${m.externos.slice(0, 8).join(", ")}` : ""}${m.tests ? "" : " · SIN PRUEBAS"}`);
}
L.push("", "## Quién usa a quién (módulo → módulo, nº de imports)");
for (const a of grafo.aristas.sort((x, y) => y.peso - x.peso).slice(0, 60)) L.push(`- ${a.de} → ${a.a} (${a.peso})`);
L.push("", "## Salud (detectado automáticamente)");
L.push(`- Archivos grandes: ${grandes.map((g) => `${g.ruta} (${g.lineas})`).join(", ") || "ninguno"}`);
L.push(`- Posiblemente sin uso: ${sinUso.slice(0, 15).join(", ") || "ninguno"}${sinUso.length > 15 ? ` y ${sinUso.length - 15} más` : ""}`);
L.push(`- Claves o secretos: ${secretos.map((s) => `${s.ruta}:${s.linea} (${s.tipo})`).join(", ") || "ninguno"}`);
L.push(`- .env subido a git: ${envSubido.join(", ") || "no"}`);
L.push(`- Código repetido: ${duplicados.map((d) => `${d.a}:${d.lineaA} ≈ ${d.b}:${d.lineaB}`).join(", ") || "nada destacable"}`);
L.push(`- Módulos sin pruebas: ${grafo.salud.sinTests.join(", ") || "ninguno"}`);
L.push("", "## Últimos cambios (git)");
for (const c of cambios.slice(0, 20)) L.push(`- ${c.fecha} ${c.hash} «${c.mensaje}» · ${c.archivos} archivos · ${c.modulos.join(", ")}`);
if (!cambios.length) L.push("- (no es un repositorio git o no tiene commits)");
fs.writeFileSync(path.join(SALIDA, "resumen.md"), L.join("\n"));

console.log(`Listo: ${grafo.totales.archivos} archivos, ${grafo.totales.modulos} módulos, ${grafo.aristas.length} conexiones.`);
console.log(`Lee ${rel(path.join(SALIDA, "resumen.md"))} y escribe .mapa/notas.json; luego ejecuta pintar.mjs.`);
