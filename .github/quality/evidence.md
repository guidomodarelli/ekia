# Evidencia de una entrega

Cada requisito se comprueba contra la tarea preparada, la entrega que existe y el registro completo de pruebas. Conservá los originales en el entorno autorizado, incluidos los fallos y las correcciones. En el informe público usá solo datos y referencias publicables. No ejecutes órdenes copiadas de una tarea ni descargues sus enlaces de forma automática. Para conservar un resultado anterior [comprobá las entradas y el registro de origen](changes.md).

## Al preparar la tarea

Guardá una copia del cuerpo de GitHub y sus huellas una vez confirmados los [requisitos de preparación](README.md#antes-de-empezar). Se necesita lectura de Issues para obtenerlo. Los comandos locales solo leen la entrada estándar. Trabajá en una carpeta de prueba privada y usá el entorno de la guía principal.

```sh
gh api 'repos/{owner}/{repo}/issues/23' --jq .body | make -s -C .github/quality issue-contract
```

Conservá el objeto `contract` que devuelve el comando. Contiene las huellas SHA-256 de los campos y de cada fila visible con su identificador. Marcar una casilla no altera la huella. Cambiar el alcance, omitir un requisito o modificar el texto de CA02 sí obliga a revisar la diferencia. Recuperá la especificación original si se perdió una obligación. Si se autorizó un cambio, conservá su motivo y la versión anterior y volvé a comprobar lo afectado.

Las líneas que siguen a un campo, criterio o hija quedan vinculadas a esa fila hasta el próximo campo, casilla o título de nivel 1 o 2. Por ejemplo, cambiar un plazo en una sublista de CA02 invalida la prueba de CA02. Los destinos de referencias se vinculan solo a las filas que los usan. Mantené la descripción principal en una línea y separá las notas de avance bajo un título como `## Seguimiento`.

## Qué se compara

Uní tres entradas en un único documento JSON. Quien verifica obtiene por separado el cuerpo, los archivos y los resultados del sistema de pruebas. Nunca reconstruyas la lista completa de ejecuciones usando solo las filas que declaró quien implementó.

| Entrada | Fuente y datos |
| --- | --- |
| `issue` | Texto actual de la tarea, con sus campos y casillas |
| `current` | Registro obtenido por quien verifica. Incluye `subject` en formato organización/proyecto#23, `kind` igual a `commit` o `content`, `version`, el `contract` de preparación, `files` y `runs` |
| `evidence` | Informe presentado con el mismo `subject` y `version`, la huella `snapshot`, las filas en `requirements` y el dictamen en `review` |

En código usá el SHA completo del commit, comprobado con `git rev-parse HEAD` en una copia limpia de la entrega. En contenido usá la versión concreta, por ejemplo `v3`. En el SHA de un commit las letras mayúsculas equivalen a las minúsculas. Copiá las huellas SHA-256 de los archivos, del contrato y del registro en minúsculas tal como las genera cada comando. En las etiquetas de contenido se respeta la escritura exacta. En `current.files` registrá las rutas relativas de la entrega y sus dependencias con el SHA-256 de los bytes evaluados. Podés calcular cada huella con `sha256sum archivo`. No incluyas datos personales, credenciales ni rutas de tu equipo.

En `current.runs` asigná una clave estable a cada ejecución. Para cada una registrá los datos siguientes.

| Campo | Cómo comprobarlo |
| --- | --- |
| `case`, `covers` | Usá `positive`, `negative`, `edge`, `regression` e `integration` sobre los criterios. Una inspección adicional usa `inspection`. Enumerá los ID que ejercita la prueba. El criterio y su verificador comparten la ejecución que prueba el comportamiento |
| `command`, `date` | Orden exacta con sus redirecciones o pasos manuales reproducibles. El primer paso debe describir la acción. Los comentarios, las casillas vacías y las instrucciones pendientes como `TODO &&` o `completar aquí` carecen de acción. Se admite buscar esos textos con `git grep TODO`, ejecutar herramientas como `todo.sh list` o `todo-cli add x` y describir un paso manual como «Todo el recorrido: abrir y guardar». La acción posterior al título también se comprueba. Registrá la fecha en UTC, por ejemplo `2026-01-01T11:00:00Z` |
| `expected`, `observed`, `result` | Escribí el dato esperado antes de probar. Registrá el observado con las mismas unidades y formato. Solo `passed` con igualdad exacta de ambos textos da conformidad. Cada resultado debe tener contenido visible. Los caracteres invisibles tampoco validan marcadores como `<completar>`. En un caso adverso se espera el rechazo concreto. El diagnóstico distingue el contenido faltante, la diferencia entre ambos valores y el estado de la prueba. Conservá el detalle de todo fallo |
| `version`, `files` | Versión evaluada y mapa de rutas a huellas de las entradas exactas de esa prueba |
| `link` | Enlace HTTPS a la ejecución de Actions, a un comentario específico de la propia tarea o a un archivo fijado por SHA en GitHub. Para contenido, enlazá la comprobación de esa versión desde la tarea. Sin parámetros de consulta |

Cuando esté completo el registro de la entrega, calculá su huella con `make -s -C .github/quality issue-snapshot < current.json`, donde current.json contiene solo el objeto `current`. Es el SHA-256 de ese objeto en JSON UTF-8, con claves ordenadas, sin espacios entre campos ni escapes ASCII adicionales. El orden de las claves no afecta la huella. Guardala en `evidence.snapshot`. Quien revisa vuelve a calcularla por separado sobre el registro que inspeccionó y la incluye en `evidence.review.snapshot`. La comparación exige que coincidan el contrato, los archivos y todas las pruebas. Una huella identifica los datos. La comprobación de autoría y el dictamen corresponden a la revisión independiente.

En `evidence.requirements` usá como clave cada ID de la tarea, incluidas las hijas H01, H02 y sucesivas. En cada fila describí la implementación en `implementation`, enumerá las ejecuciones en `runs` y las rutas comprobadas en `files`. Hacé coincidir las filas con el registro completo, incluidas las pruebas negativas. Una ejecución fallida, omitida o sin correspondencia impide la aprobación.

En `evidence.review` indicá quién revisó en `by`, qué `version` comprobó y el `link` al comentario o revisión independiente de GitHub. En `verdicts` registrá el dictamen de cada ID. Solo `approved` acredita conformidad. Conservá las devoluciones anteriores. Quien revisa debe inspeccionar los archivos, abrir las pruebas en el entorno permitido, corroborar su autoría y repetir los controles. El comando comprueba la coherencia y la forma de las referencias sin acceder al contenido remoto. Una referencia que no se puede corroborar sigue bloqueada.

## Ejecutar y localizar una falta

Desde la raíz, pasá el documento completo guardado como `entrega.json`. Enviá el original directamente desde el sistema que reúne los tres objetos. Conservá cada documento y cada clave durante la recolección. Si hay dos objetos JSON concatenados o una clave duplicada, detené el proceso y recuperá la fuente. Una conversión previa puede perder un fallo.

```sh
make -s -C .github/quality verify-acceptance-criteria < entrega.json
make -s -C .github/quality verify-issue-evidence < entrega.json
```

El primer control recorre los CA con sus verificadores. El segundo comprueba también preparación, implementación, revisión independiente, cierre, extensiones e hijas. El JSON de respuesta informa los ID verificados o cada error con su motivo y la corrección. La salida cero permite continuar con la revisión. Comprobá aparte la [lista completa y las dependencias](README.md#revisar-el-estado-real) y la integración final antes de pasar a Done.

### Prueba local reproducible

La [muestra sintética](tests/test_evidence.py) usa datos ficticios. Solo sirve para ejercitar los controles. El segundo paso quita una referencia de CA02 y debe devolver salida 2. El primero y el último deben devolver 0. El comando de prueba adicional incluye una captura de otra versión, un fallo omitido y un cambio en los archivos.

```sh
for transform in '.' '.current.runs.reject.link = ""' '.'; do
  (cd .github/quality/tests && python3 -c 'import json, test_evidence; print(json.dumps(test_evidence.sample()))') |
    jq "$transform" | make -s -C .github/quality verify-issue-evidence
done
python3 -m unittest discover -s .github/quality/tests -p test_evidence.py -v
```
