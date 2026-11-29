# AGENTS.md

Reglas para los agentes (Claude, Codex) que trabajan en el kit ekia y en Felia. Este archivo es la fuente canónica: `CLAUDE.md` solo lo importa. Para agregar o cambiar una regla, editá acá.

## Orquestación con subagentes

- La orquestación con subagentes, con la excepción de los cambios chicos, está en las reglas globales de Guido.

## Verificación visual de Felia

- Cada cambio con impacto visible en Felia lo revisa el agente principal en el navegador antes de entregarlo, aunque haya delegado la implementación o las pruebas.
- Probá el flujo afectado con datos reales, en escritorio y en un ancho angosto o en `lite.html` (un reel vertical deja poco lugar a los controles), con textos largos (títulos, comentarios, guiones) y estados límite (vacío, muchos ítems, un error): que todo se lea completo y los controles sigan usables. Si encontrás un problema, corregilo y volvé a mirar.
- Buscá la causa de un problema visual en lo compartido (los CSS y scripts de `web/public/`, `web/src/comun.ts`) y, si es común, arreglalo ahí. Cada página tiene su propio `<style>` inline: si el arreglo va en una, buscá la misma regla en las otras páginas y revisalas también.
- Al entregar, decí qué revisaste y qué quedó sin ver y por qué. Con la revisión pendiente, el cambio visual no está terminado.
- Para cambios riesgosos del servidor (`felia/web/public/_worker.js`), usá `python herramientas/felia.py sandbox` (`start`, editar su `web/`, `build`, probar, `deploy`): nunca levantes otro `wrangler` dentro de `felia/`, porque cuelga la Felia que está andando.

## Fuentes y compilación de Felia

- Se edita `felia/web/` (páginas `.html` en su raíz, TypeScript en `web/src/`, lo estático y `_worker.js` en `web/public/`). `felia/dist/` lo genera Vite: no se edita ni se commitea.
- Con Felia prendida, compilá con `python herramientas/felia.py compilar` (pasa solo lo que cambió, el servidor al final). `bun run build` vacía `dist/` antes de escribir: usalo con Felia apagada o en un worktree. `abrir`/`levantar` compilan solos y, si falla, no prenden Felia.
- `comun.ts` se compila a `/comun.js` como script clásico (IIFE) y va primero en el `<head>` con `<script vite-ignore src="/comun.js">`: no lo pases a `type="module"`, porque los scripts inline usan `esc` mientras se lee la página.
- Nada visible cambia con la compilación: no actives la minificación de CSS ni assets con hash sin revisarlo en el navegador, y no toques los marcadores `{{TITLE}}`, `{{VID}}`, `{{ORIGIN}}`, `{{AR}}` ni el `<head>` donde el servidor inyecta su script.
- Antes de entregar un cambio en `felia/`: `cd felia && bun install --frozen-lockfile && bun run build && bun lint && bun check && bun run fmt:check && bun run test`, con el Bun del kit (`bun/`) y su Node (`node/`) primero en el `PATH`. `bun run test` es Vitest; `bun test` sería el runner de Bun.

## Paquetes de Felia

Adaptado de Trama (`guidomodarelli/trama`, `AGENTS.md`, Convenciones).

- Usá Bun como gestor de paquetes: el del kit, en `bun/` (`bun/bun.exe` en Windows, `bun/bin/bun` en Mac y Linux), nunca uno global. Nunca uses npm, pnpm ni Yarn para gestionar paquetes.
- Versioná siempre `felia/bun.lock`.
- Las versiones van exactas, sin `^`, `~`, `>=`, `*` ni `latest`, también en `engines` y `packageManager`. `felia/bunfig.toml` tiene `install.exact = true` para que `bun add` las guarde así.
- El runtime va aparte: Vite y wrangler corren con el Node del kit (`node/`); Bun solo instala y corre los scripts.
- `bun lint`, `bun check` y `bun fmt` corren los scripts del mismo nombre de `felia/package.json`; adentro, `bun check` y `bun fmt` llevan `--no-script` para no llamarse a sí mismos. El Bun 1.4.5 publicado no trae linter, así que `lint` usa oxlint con `felia/.oxlintrc.json`.

## Commits

- Cada cambio chico se commitea y se pushea apenas está terminado y verificado, sin esperar a que lo pidan (Guido, 28/11/2026). Un commit por cambio, con un mensaje en español que describa solo lo que trae ese diff.
- Se stagea por ruta. Lo que el usuario tenía sin commitear antes de empezar queda afuera, salvo que lo pida.
- Vale también para la carpeta de trabajo (`Documents/Editar con IA`, repo `slate`).

## Datos que no se renombran

DOOM pasó a llamarse Felia el 28/11/2026, pero estos nombres siguen como estaban porque ya están en los datos guardados: el bucket `doom-videos`, la sal `doom:` de las contraseñas, la cookie `doom_celu` y la base `enlaces-editar-con-ia`. `felia/web/src/comun.ts` (compilado a `/comun.js`) migra las preferencias del navegador de `doom_*` a `felia_*`.

## Tests

```bash
cd herramientas && ../python/Scripts/python.exe -m unittest discover -s tests -v
```

Los de integración compilan y prenden una Felia propia en otro puerto, nunca la del usuario. Los de las páginas son de Vitest: `cd felia && bun run test`.
