**Tipo** · Subtarea
**Superior** · #101
**Prioridad** · P0
**Objetivo** · Detectar marcas de tiempo negativas antes de guardar.
**Alcance** · Validar los instantes de inicio sin cambiar el formato del archivo.
**Entradas** · Una palabra con tiempo cero y una con tiempo de −1 segundo.
**Dependencias** · Ninguna
**Implementa** · Equipo de formatos
**Revisa** · Equipo de calidad
**Evidencia** · Incluir en el PR la salida de la prueba del validador y del guardado.

## Preparación · Definition of Ready

- [x] **R01** Se comprobaron entradas, acceso y alcance con el equipo de transcripción.
- [x] **R02** Se verificó que el guardado actual admite marcas negativas y se leyeron las reglas.
- [x] **R03** Se prepararon los casos cero y menos uno.

## Implementación

- [ ] **I01** Rechazar el inicio negativo antes de abrir el archivo de escritura.

## Criterios de aceptación

- [ ] **CA01 · Recorrido principal.** Se acepta una palabra que empieza en cero.
- [ ] **CA02 · Caso límite.** El guardado rechaza −1 e identifica la palabra afectada.
- [ ] **CA03 · Integración.** Reintentar con cero persiste una sola palabra.

## Verificadores obligatorios

- [ ] **V01 → CA01.** Probar cero y menos uno y comparar la decisión del validador.
- [ ] **V02 → CA02.** Verificar el identificador de la palabra rechazada y que no se escribió el archivo.
- [ ] **V03 → CA03.** Guardar el dato corregido y leerlo con el lector de transcripciones.
- [ ] **V04 · Independiente.** Inspeccionar el archivo resultante y repetir los tres casos.

## Cierre · Definition of Done

- [ ] **D01** Se aprobaron todas las casillas, criterios, verificadores y dependencias.
- [ ] **D02** Cada requisito enlaza implementación, archivos, versión, fecha, comandos, resultado esperado y observado, prueba y dictamen.
- [ ] **D03** Hay revisión independiente favorable de la versión final y cero bloqueos o regresiones.
- [ ] **D04** Se actualizaron los documentos y se enlazó la entrega integrada con su PR y commit o pieza y versión.
- [ ] **D05** Se actualizaron la tarea superior y las limitaciones y se repitieron los controles afectados por cambios.
