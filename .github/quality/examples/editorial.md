**Tipo** · Tarea
**Superior** · #100
**Prioridad** · P0
**Objetivo** · Corregir la frase de una pieza conservando sus dos marcas de tiempo.
**Alcance** · Texto y tiempos locales de la pieza. El paquete de prueba contiene solo material sintético.
**Entradas** · Dos marcas a 0,1 y 0,6 segundos y una frase breve en dos versiones.
**Dependencias** · Ninguna
**Implementa** · Equipo de transcripción
**Revisa** · Equipo de control editorial
**Evidencia** · Enlazar las versiones de la pieza y cada control en la tarea autorizada.

## Preparación · Definition of Ready

- [x] **R01** Confirmamos el alcance, los permisos y la ubicación de las dos versiones.
- [x] **R02** Revisamos las reglas y localizamos qué controles usan texto y cuáles solo tiempos.
- [x] **R03** Preparamos las dos marcas originales y otra copia con un valor negativo.

## Implementación

- [ ] **I01** Publicar la frase revisada junto con los mismos tiempos y conservar el original.

## Criterios de aceptación

- [ ] **CA01 · Recorrido principal.** Las dos marcas se conservan en el mismo orden y con la misma precisión.
- [ ] **CA02 · Caso límite.** Se rechazan tiempos negativos y se conserva el archivo original.
- [ ] **CA03 · Integración.** La pieza contiene la frase correspondiente a la versión, sin repeticiones ni cambios en las marcas.

## Verificadores obligatorios

- [ ] **V01 → CA01.** Contrastar los dos tiempos antes y después de la corrección.
- [ ] **V02 → CA02.** Introducir una marca negativa, comprobar el rechazo y contrastar los bytes originales.
- [ ] **V03 → CA03.** Reabrir el paquete completo, contrastar el texto y recuperar la lectura tras retirar el acceso.
- [ ] **V04 · Independiente.** Otro agente inspecciona las piezas y repite las pruebas en una copia aislada.

## Cierre · Definition of Done

- [ ] **D01** Se comprobaron todas las casillas, dependencias y criterios.
- [ ] **D02** Cada ID conserva su prueba, huellas, fecha y resultado para la versión indicada.
- [ ] **D03** La revisión independiente es favorable y no quedan observaciones ni bloqueos.
- [ ] **D04** Se actualizaron las guías y se enlazó la pieza verificada con su versión.
- [ ] **D05** Se actualizó el seguimiento y se volvieron a comprobar los cambios.
