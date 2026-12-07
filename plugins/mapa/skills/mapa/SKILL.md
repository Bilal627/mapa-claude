---
name: mapa
description: Dibuja un mapa interactivo del proyecto que hay en la carpeta actual. Muestra qué partes tiene, cómo se conectan, qué se puede romper al cambiar un archivo, qué conviene mejorar (con el prompt listo) y los últimos cambios de git. Úsala cuando el usuario escriba /mapa o pida «hazme un mapa del proyecto», «no sé cómo está organizada mi app», «qué se rompe si toco esto», «revisa mi proyecto» o «analiza mi repo».
---

# /mapa: el mapa de tu proyecto

Generas `.mapa/mapa.html`, una página que el usuario abre en su navegador. Todo ocurre en su ordenador: no se sube código a ningún sitio.

Los scripts están en la carpeta `scripts/` de esta skill, junto a este archivo. Necesitan Node 18 o superior y no tienen dependencias.

## Pasos

1. **Escanear.** Desde la raíz del proyecto del usuario, ejecuta:
   ```
   node "<carpeta de esta skill>/scripts/escanear.mjs" .
   ```
   Saca el grafo real de imports (JS/TS y Python), los módulos, los avisos automáticos y el historial de git. Lo guarda en `.mapa/grafo.json` y `.mapa/resumen.md`.
   - Si no hay Node, díselo al usuario y para. No intentes hacer el grafo a mano.

2. **Entender.** Lee `.mapa/resumen.md`, no el `grafo.json`, que es grande.
   - Para entender qué hace cada módulo, abre sus 1–3 archivos principales: los que salen primero en su línea.
   - No leas el proyecto entero.
   - Si algún aviso automático (claves, `.env` subido) parece un falso positivo, ábrelo y compruébalo.

3. **Escribir `.mapa/notas.json`** en el idioma del usuario (español si no está claro), con esta forma exacta:
   ```json
   {
     "nombre": "Nombre legible del proyecto",
     "resumen": "2-3 frases: qué es la app, cómo está montada (framework, base de datos, servicios) y su estado general.",
     "modulos": {
       "<id exacto del módulo>": { "nombre": "Nombre corto y humano (p. ej. «Pagos»)", "descripcion": "Una frase: qué hace esta parte, para alguien que no programa." }
     },
     "mejoras": [
       {
         "titulo": "Qué arreglar, en pocas palabras",
         "prioridad": "alta | media | baja",
         "por_que": "Qué puede pasar si no se arregla, en lenguaje llano.",
         "archivos": ["ruta/exacta.ts"],
         "prompt": "Prompt completo, listo para pegar en Claude Code, que arregle esto sin romper lo demás y diga cómo comprobarlo."
       }
     ],
     "cambios": "2-3 frases sobre qué se ha estado haciendo según los últimos commits y qué zona del proyecto se mueve más. Vacío si no hay git."
   }
   ```
   Reglas:
   - **Pon un nombre y una descripción a todos los módulos** de `resumen.md`, con el id exacto.
   - **Mejoras: entre 3 y 7, ordenadas por prioridad.**
     - **Alta:** seguridad (claves en el código, variables secretas con prefijo público, `.env` subido, rutas de API sin comprobar quién llama) y cosas que rompen datos.
     - **Media:** archivos enormes, código repetido y partes críticas sin pruebas.
     - **Baja:** limpieza.
   - Cada mejora tiene que salir de algo que has visto en el código o en los avisos. No inventes problemas ni cifras.
   - Escribe los prompts largos y concretos: archivos, qué cambiar, qué no tocar y cómo probarlo.

4. **Pintar.**
   ```
   node "<carpeta de esta skill>/scripts/pintar.mjs" . --abrir
   ```
   Crea `.mapa/mapa.html`, lo abre en el navegador y añade `.mapa/` al `.gitignore` si existe.

5. **Contestar al usuario** en pocas líneas:
   - el resumen del proyecto;
   - las 3 mejoras más importantes;
   - dónde está el mapa (`.mapa/mapa.html`).

   Recuérdale que puede volver a lanzar `/mapa` después de hacer cambios para actualizarlo.

## Si el proyecto es muy grande

Si `resumen.md` dice «RECORTADO», avisa al usuario de que el mapa cubre los primeros 4.000 archivos. Ofrécele lanzarlo sobre una subcarpeta: `node escanear.mjs ./app`.
