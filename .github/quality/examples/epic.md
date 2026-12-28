**Tipo** · Épica
**Superior** · Ninguna
**Prioridad** · P0
**Objetivo** · Abrir, editar y recuperar una transcripción sin perder los tiempos.
**Alcance** · Lectura y escritura locales. Se excluyen la sincronización remota y la captura de audio.
**Entradas** · Una transcripción sintética de dos palabras y permisos de escritura en un directorio de prueba.
**Dependencias** · Ninguna
**Implementa** · Equipo de edición
**Revisa** · Equipo de integración
**Evidencia** · Registrar en la épica cada versión hija y la comparación de las dos lecturas.

## Tareas de la épica

- [ ] #101 · Conservar tiempos al guardar.
- [ ] #102 · Verificar la reapertura desde el editor.

## Preparación · Definition of Ready

- [x] **R01** Se confirmaron responsables, alcance y permisos de escritura.
- [x] **R02** Se reprodujo la pérdida de decimales y se revisaron las reglas.
- [x] **R03** Están disponibles una transcripción y una variante con un valor negativo.

## Implementación

- [ ] **I01** Integrar el guardado validado con la reapertura desde el editor.

## Criterios de aceptación

- [ ] **CA01 · Recorrido principal.** Tras editar la segunda palabra, se conserva su nuevo texto y su tiempo.
- [ ] **CA02 · Caso límite.** El editor rechaza el tiempo negativo sin perder la versión anterior.
- [ ] **CA03 · Integración.** Corregir, guardar y reabrir devuelve ambas palabras una sola vez.

## Verificadores obligatorios

- [ ] **V01 → CA01.** Comparar palabras y tiempos tras el reinicio correcto y tras alterar una marca.
- [ ] **V02 → CA02.** Escribir −1 y comparar la transcripción guardada con la inicial.
- [ ] **V03 → CA03.** Corregir el dato y repetir el recorrido del editor y las pruebas de ambas tareas.
- [ ] **V04 · Independiente.** Repetir desde una copia limpia y revisar cada entrega y su integración.

## Cierre · Definition of Done

- [ ] **D01** Se aprobaron todas las casillas, criterios, verificadores y dependencias.
- [ ] **D02** Cada requisito enlaza implementación, archivos, versión, fecha, comandos, resultado esperado y observado, prueba y dictamen.
- [ ] **D03** Hay revisión independiente favorable de la versión final y cero bloqueos o regresiones.
- [ ] **D04** Se actualizaron los documentos y se enlazó la entrega integrada con su PR y commit o pieza y versión.
- [ ] **D05** Se actualizaron la tarea superior y las limitaciones y se repitieron los controles afectados por cambios.
