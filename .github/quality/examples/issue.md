**Tipo** · Tarea
**Superior** · #100
**Prioridad** · P0
**Objetivo** · Conservar las marcas de tiempo al guardar una transcripción.
**Alcance** · Guardado y lectura local de texto. Se excluye el reconocimiento de voz.
**Entradas** · Dos palabras de prueba a 0,1 y 0,6 segundos y un archivo temporal.
**Dependencias** · Ninguna
**Implementa** · Equipo de transcripción
**Revisa** · Equipo de control editorial
**Evidencia** · Adjuntar al PR el archivo de prueba y el resultado del test por criterio.

## Preparación · Definition of Ready

- [x] **R01** Confirmamos alcance, entradas, permisos y dependencias sin bloqueos.
- [x] **R02** Revisamos las reglas y reproducimos la pérdida de precisión al guardar.
- [x] **R03** Preparamos una muestra ordenada y otra con un tiempo negativo.

## Implementación

- [ ] **I01** Validar los tiempos antes de escribir y conservar la precisión original.

## Criterios de aceptación

- [ ] **CA01 · Recorrido principal.** La lectura devuelve 0,1 y 0,6 segundos en ese orden.
- [ ] **CA02 · Caso límite.** Un tiempo negativo rechaza el guardado y deja el contenido intacto.
- [ ] **CA03 · Integración.** Al corregir el tiempo y volver a guardar quedan dos palabras sin duplicados.

## Verificadores obligatorios

- [ ] **V01 → CA01.** Comparar cada valor antes y después de guardar y repetir con un valor cambiado.
- [ ] **V02 → CA02.** Enviar −1 y comprobar el rechazo y la igualdad de los bytes guardados.
- [ ] **V03 → CA03.** Repetir la operación con 0,1, volver a leer y ejecutar la suite de transcripción.
- [ ] **V04 · Independiente.** Otra persona reproduce las tres pruebas e inspecciona el archivo.

## Cierre · Definition of Done

- [ ] **D01** Se aprobaron todas las casillas, criterios, verificadores y dependencias.
- [ ] **D02** Cada requisito enlaza implementación, archivos, versión, fecha, comandos, resultado esperado y observado, prueba y dictamen.
- [ ] **D03** Hay revisión independiente favorable de la versión final y cero bloqueos o regresiones.
- [ ] **D04** Se actualizaron los documentos y se enlazó la entrega integrada con su PR y commit o pieza y versión.
- [ ] **D05** Se actualizaron la tarea superior y las limitaciones y se repitieron los controles afectados por cambios.
