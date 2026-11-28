# Herramientas de podcast (para proyectos de Premiere)

Son de solo lectura sobre tu proyecto: nunca lo pisan. `fixsync.py` escribe una COPIA nueva.

| Script | Para qué |
|---|---|
| `dump.py` + `lib.py` | Lee una secuencia de un `.prproj`: cortes, escalas, posiciones y volúmenes de cada clip. `PRPROJ="<proyecto.prproj>" python dump.py "<secuencia>" 0 <desde_s> <hasta_s>` (el 0 es la primera secuencia con ese nombre; -1 la última). |
| `fixsync.py` | Mide el desfase de cada clip de audio de A2 (invitados) contra A1 (cámara general) por envolvente de voz y escribe una copia del proyecto con los in-points corregidos, con precisión menor a un cuadro. `python fixsync.py <proyecto.prproj> "<secuencia>" <copia.prproj> [--dry]` (con `--dry` solo mide). |

Usá el Python del kit: `~/editar-con-ia/python/Scripts/python.exe`.
