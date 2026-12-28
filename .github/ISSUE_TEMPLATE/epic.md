---
name: Épica
about: Varias entregas con un recorrido integrado
title: "[Épica] "
---

<!-- Reemplazá los campos entre ángulos. Usá datos permitidos. Marcá cada casilla solo después de comprobarla. Consultá .github/quality/README.md. -->
**Tipo** · Épica
**Superior** · <referencia o Ninguna>
**Prioridad** · <P0 a P3>
**Objetivo** · <resultado observable para quien usa la entrega>
**Alcance** · <qué cambia y qué queda afuera>
**Entradas** · <datos de prueba, permisos y condiciones iniciales>
**Dependencias** · <referencias separadas por comas o Ninguna>
**Implementa** · <responsable del cambio>
**Revisa** · <responsable independiente>
**Evidencia** · <dónde y cómo reproducir las pruebas sin exponer datos privados>

## Tareas de la épica

- [ ] <referencia> · <resultado obligatorio>

## Preparación · Definition of Ready

- [ ] **R01** Confirmar alcance, entradas, permisos y dependencias. Registrar y resolver bloqueos.
- [ ] **R02** Revisar las reglas y el flujo vigente y reproducir el caso inicial.
- [ ] **R03** Preparar los datos del recorrido principal y del caso límite.

## Implementación

- [ ] **I01** <cambio concreto y su integración>

## Criterios de aceptación

- [ ] **CA01 · Recorrido principal.** <acción y resultado esperado>
- [ ] **CA02 · Caso límite.** <entrada adversa y comportamiento esperado>
- [ ] **CA03 · Integración.** <recuperación tras CA02, sin pérdidas ni duplicados>

## Verificadores obligatorios

- [ ] **V01 → CA01.** <prueba positiva y negativa y cómo distinguirlas>
- [ ] **V02 → CA02.** <reproducción del límite y prueba que detecta la regresión>
- [ ] **V03 → CA03.** <repetición desde la entrada habitual y regresiones>
- [ ] **V04 · Independiente.** Inspeccionar la entrega y repetir los controles críticos. Emitir dictamen por criterio.

## Cierre · Definition of Done

- [ ] **D01** Se aprobaron todas las casillas, criterios, verificadores y dependencias.
- [ ] **D02** Cada requisito enlaza implementación, archivos, versión, fecha, comandos, resultado esperado y observado, prueba y dictamen.
- [ ] **D03** Hay revisión independiente favorable de la versión final y cero bloqueos o regresiones.
- [ ] **D04** Se actualizaron los documentos y se enlazó la entrega integrada con su PR y commit o pieza y versión.
- [ ] **D05** Se actualizaron la tarea superior y las limitaciones y se repitieron los controles afectados por cambios.
