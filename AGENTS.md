# AGENTS.md

Reglas para los agentes (Claude, Codex) que trabajan en el kit ekia y en Felia. Este archivo es la fuente canónica: `CLAUDE.md` solo lo importa. Para agregar o cambiar una regla, editá acá.

## Orquestación con subagentes

Adaptado de Trama (`guidomodarelli/trama`, `AGENTS.md`).

- Para cada tarea nueva del usuario, creá un subagente nuevo y delegale el trabajo, sea de análisis, búsqueda, implementación o verificación operativa.
- Si una instrucción continúa una tarea que ya está atendiendo un subagente activo, o trata un tema parecido, pasásela a ese subagente para no duplicar el trabajo.
- El chat principal orquesta: reparte las tareas, integra y verifica lo que devuelven los subagentes y le cuenta al usuario el estado y el resultado.
- Los cambios chicos y puntuales (una línea, un texto, un color) los hace el chat principal directamente: delegarlos cuesta más que hacerlos. Hacerlo directo no saltea nada: corré las mismas pruebas y verificaciones que correría un subagente. Si el cambio toca comportamiento, datos o un contrato, ya no es chico y se delega.

## Verificación visual de Felia

- Cada cambio con impacto visible en Felia lo revisa el agente principal en el navegador antes de entregarlo, aunque haya delegado la implementación o las pruebas.
- Probá el flujo afectado con datos reales y en un ancho angosto (un reel vertical deja poco lugar a los controles). Si encontrás un problema, corregilo y volvé a mirar.
- Para cambios riesgosos del servidor (`felia/public/_worker.js`), usá `python herramientas/felia.py sandbox`: nunca levantes otro `wrangler` dentro de `felia/`, porque cuelga la Felia que está andando.

## Commits

- Cada cambio chico se commitea y se pushea apenas está terminado y verificado, sin esperar a que lo pidan (Guido, 28/11/2026). Un commit por cambio, con un mensaje en español que describa solo lo que trae ese diff.
- Se stagea por ruta. Lo que el usuario tenía sin commitear antes de empezar queda afuera, salvo que lo pida.
- Vale también para la carpeta de trabajo (`Documents/Editar con IA`, repo `slate`).

## Datos que no se renombran

DOOM pasó a llamarse Felia el 28/11/2026, pero estos nombres siguen como estaban porque ya están en los datos guardados: el bucket `doom-videos`, la sal `doom:` de las contraseñas, la cookie `doom_celu` y la base `enlaces-editar-con-ia`. `felia/public/comun.js` migra las preferencias del navegador de `doom_*` a `felia_*`.

## Tests

```bash
cd herramientas && ../python/Scripts/python.exe -m unittest discover -s tests -v
```

Los de integración prenden una Felia propia en otro puerto, nunca la del usuario.
