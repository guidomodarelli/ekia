# Créditos de los modelos del visor de cámara

Los modelos de esta carpeta los sirve Reloop al visor de cámara de Guiones.

- `mannequin.glb`, `furniture.glb` y `place-*.glb`: hechos desde cero en Blender por `reloop/blender/mannequin.py` y
  `reloop/blender/diorama.py`.
- `prop-clock.glb`: el reloj despertador de mesa. Es una obra derivada de **«measurement_clock_alarm_a01»**, de
  **NVIDIA Corporation**, parte del dataset *NVIDIA SimReady Assets*
  (https://huggingface.co/datasets/nvidia/simready-assets/tree/main/measurement_clock_alarm_a01), publicado bajo la
  licencia **Creative Commons Atribución 4.0 Internacional (CC BY 4.0)**: https://creativecommons.org/licenses/by/4.0/.
  **Se modificó:** se le sacó el vidrio, se bajó la malla de ~82.000 a 10.000 triángulos, se horneó la luz de la
  habitación del visor en una sola textura WebP de 1024 px (en lugar de sus texturas PBR) y se agregó una pose acostada.
  Lo arma `reloop/blender/simready.py`.
