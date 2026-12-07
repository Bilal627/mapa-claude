#!/usr/bin/env node
// Junta .mapa/grafo.json (escáner) y .mapa/notas.json (lo que escribe Claude) en una sola página: .mapa/mapa.html
// Uso: node pintar.mjs [carpeta-del-proyecto] [--abrir]
import fs from "node:fs";
import path from "node:path";
import { exec } from "node:child_process";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const RAIZ = path.resolve(args.find((a) => !a.startsWith("--")) || ".");
const DIR = path.join(RAIZ, ".mapa");
const AQUI = path.dirname(fileURLToPath(import.meta.url));

const leer = (f, porDefecto) => { try { return JSON.parse(fs.readFileSync(path.join(DIR, f), "utf8")); } catch (e) { if (porDefecto !== undefined) return porDefecto; throw e; } };
let grafo;
try { grafo = leer("grafo.json"); } catch { console.error("No encuentro .mapa/grafo.json: ejecuta primero escanear.mjs"); process.exit(1); }
let notas = {};
try { notas = leer("notas.json", {}); } catch (e) { console.error("notas.json no es un JSON válido: " + e.message); process.exit(1); }

const datos = JSON.stringify({ grafo, notas }).replace(/</g, "\\u003c");
const html = fs.readFileSync(path.join(AQUI, "plantilla.html"), "utf8")
  .replace("/*__DATOS__*/null", () => datos)
  .replace("__TITULO__", () => String(grafo.proyecto).replace(/[<>&"]/g, ""));
const salida = path.join(DIR, "mapa.html");
fs.writeFileSync(salida, html);
// que .mapa no acabe subido a git
try {
  const gi = path.join(RAIZ, ".gitignore");
  const actual = fs.existsSync(gi) ? fs.readFileSync(gi, "utf8") : null;
  if (actual !== null && !/^\/?\.mapa\/?$/m.test(actual)) fs.appendFileSync(gi, (actual.endsWith("\n") || !actual ? "" : "\n") + ".mapa/\n");
} catch {}
console.log("Mapa listo: " + salida);
if (args.includes("--abrir")) {
  const cmd = process.platform === "win32" ? `start "" "${salida}"` : process.platform === "darwin" ? `open "${salida}"` : `xdg-open "${salida}"`;
  exec(cmd);
}
