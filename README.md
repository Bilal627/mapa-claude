# /mapa para Claude Code

Escribe `/mapa` dentro de tu proyecto y Claude te abre en el navegador un mapa interactivo con:

- **Las partes de tu app** y cómo se conectan, cada una con una frase de qué hace.
- **Qué se rompe si cambias algo:** pinchas un archivo y ves todo lo que depende de él.
- **Qué mejorar primero**, con el prompt listo para pegárselo a Claude Code:
  - claves a la vista;
  - `.env` subido;
  - archivos enormes;
  - código repetido;
  - partes sin pruebas.
- **Los últimos cambios** de git y qué zonas del proyecto tocaron.

Es gratis y todo ocurre en tu ordenador: tu código no se sube a ningún sitio. Funciona con proyectos en JavaScript/TypeScript (Next.js, React, Vite, Node…) y Python.

## Instalación

Necesitas [Claude Code](https://claude.com/claude-code) y Node 18 o superior.

Dentro de Claude Code:

```
/plugin marketplace add Bilal627/mapa-claude
/plugin install mapa@mapa-claude
```

Reinicia Claude Code, entra en la carpeta de tu proyecto y escribe:

```
/mapa
```

### Sin plugins (instalación manual)

Copia la carpeta `plugins/mapa/skills/mapa` en `~/.claude/skills/mapa`. En Windows es `C:\Users\<tú>\.claude\skills\mapa`.

## Qué genera

Una carpeta `.mapa/` en tu proyecto, que se añade sola al `.gitignore`:

| Archivo | Qué es |
|---|---|
| `mapa.html` | El mapa. Ábrelo con doble clic. |
| `grafo.json` | Las conexiones reales entre archivos, sacadas de los `import`. No se las inventa la IA. |
| `notas.json` | Lo que escribe Claude: nombres, descripciones y mejoras. |
| `resumen.md` | El resumen que lee Claude. |

Vuelve a lanzar `/mapa` después de hacer cambios para actualizarlo.

## Licencia

MIT
