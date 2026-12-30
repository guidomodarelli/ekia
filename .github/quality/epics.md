# Comprobar la épica completa

Una épica aprueba cuando cada entrega obligatoria está comprobada y el recorrido conjunto funciona con esas mismas versiones. El control lee GitHub en cada ejecución. No modifica la tarea, el tablero, las relaciones ni los comprobantes.

## Preparación y consulta

1. Usá el [entorno de pruebas](README.md) y una sesión de GitHub CLI con lectura de contenido, incidencias y PR de los repositorios necesarios. Confirmá la tarea raíz, alcance, revisores, permisos y dependencias. Las filas de hijas y bloqueos deben conservar su orden.
2. Prepará cada [registro de entrega](completion.md) desde las tareas terminales hacia arriba. En `current.inputs` incluí cada relación directa una sola vez con la versión, la huella de la entrega y el ID del cierre vigente de esa tarea. Contrastá los tres datos con el registro autorizado y el historial de eventos. La prueba conjunta tiene que ser posterior a esos cierres.
3. En cada tarea con hijas o dependencias, vinculá en Done una ejecución `integration` que cubra CA03, V03 y todas las filas de hijas declaradas, por ejemplo `["CA03","V03","H01","H02"]`. Incluí cada comprobación y su contraste en la revisión independiente. Antes de publicar el registro, ejecutá `verify-definition-of-done` para contrastar la cobertura con la tarea declarada. Para una hija nativa también registrá su entrega en `current.inputs`. Verificá el resultado integrado de esas versiones por la ruta de uso habitual.
4. Indicá el repositorio de confianza y pasá el número de la épica por la entrada estándar. El control acepta la URL completa o el formato `organizacion/proyecto#100`. Sustituí el ejemplo por la referencia real.

```sh
export GITHUB_REPOSITORY=organizacion/proyecto
printf '%s\n' '#100' | make -s -C .github/quality verify-epic-completion
```

El control lee la rama predeterminada y el ID del propietario de cada repositorio. `QUALITY_ATTESTORS` admite ID adicionales del proyecto principal separados por comas. Verificá esas cuentas antes de usarlas. Para una comprobación local privada, `QUALITY_REPOSITORIES` permite indicar otros repositorios autorizados separados por comas. En estos solo se reconoce al propietario. Los controles de cierre y de PR de guidomodarelli/slate y guidomodarelli/ekia leen también las dependencias del otro proyecto. Ningún texto de una tarea amplía ese alcance. Los cierres comprueban la identidad pública del otro repositorio, su rama, su propietario y las firmas exigidas por Slate. La escritura sigue limitada al repositorio de origen. Para repetir un cierre usá el evento original en el modo de solo lectura de completion.yml. No publiques referencias privadas en una tarea pública.

## Interpretar el resultado

- `ok` y `ready` indican si es posible acreditar la verificación. Con la raíz todavía abierta se puede hacer una comprobación previa. Un resultado favorable en ese estado deja pendiente el cierre. Repetí el control después de cerrar y antes de acreditar la entrega en una tarea superior.
- `progress.total` cuenta las tareas únicas detectadas, incluida la raíz. `completed` exige cierre por cumplimiento y comprobantes vigentes del nodo y de todo lo que requiere. `terminals` cuenta las tareas sin hijas, aun cuando dependan de otras. Los bloqueos no son subtareas. Si alguna hija está mal indicada o no se puede determinar la lista de hijas, la tarea queda fuera del recuento de terminales hasta comprobar la lista.
- `levels` muestra en cada nivel el total, los cierres comprobados y los pendientes. La raíz está en el nivel cero. Una tarea compartida aparece a su distancia más corta. Las rutas usan H para las hijas y B para las dependencias. H02/B01 identifica el primer bloqueo de la segunda hija. Los errores se muestran en la primera ruta inspeccionada o en la relación específica que requiere corrección.
- `scope_complete` indica si se pudo recorrer la estructura. Si es falso, el total solo describe lo que se pudo conocer. El control conserva las referencias ya leídas y las declaradas en la tarea. Antes del dictamen se vuelven a consultar las identidades de las hijas y dependencias nativas, incluso si no varió su cantidad. Se vuelve a leer cada tarea después de sus relaciones y descendientes, con la raíz al final. GitHub no ofrece una lectura atómica del conjunto. Repetí el control ante un cambio posterior. Si una relación queda incompleta o cambia durante la lectura, el trabajo afectado y sus superiores quedan pendientes. Un permiso ausente para revisar un comprobante también impide aprobar aunque la estructura se conozca. Una salida distinta de cero devuelve `errors` con cada causa y su corrección. La ausencia de datos, un descarte, un ciclo o una consulta interrumpida nunca acreditan una entrega.

## Recuperación

Un cambio posterior en el repositorio no obliga a reabrir las tareas ya cerradas. Si la persona responsable pide reabrir una, comprobá su nuevo registro y repetí la integración de las tareas abiertas que la usen. Actualizá las huellas e identificadores de cierre a medida que recuperás las ramas. Los componentes que sigan vigentes conservan su progreso. Un número de versión repetido por sí solo no acredita un cierre nuevo. Si falta acceso, recuperalo en el entorno autorizado y repetí el comando. El informe evita imprimir nombres de repositorios, datos de la tarea o enlaces recibidos.

Para ensayar una dependencia compartida por dos ramas, la reapertura y los fallos de integración con datos sintéticos, ejecutá desde la raíz del repositorio.

```sh
python3 -m unittest discover -s .github/quality/tests -p test_epics.py -v
python3 -m unittest discover -s .github/quality/tests -p test_related_deliveries.py -v
```

La muestra tiene cuatro registros únicos. Al reabrir la dependencia compartida, el progreso comprobado baja de cuatro a cero. Al acreditar de nuevo la entrega, las dos ramas y la integración de la raíz, sube sucesivamente a uno, dos, tres y cuatro. Si solo falla la prueba conjunta de la raíz, los otros tres siguen acreditados.
