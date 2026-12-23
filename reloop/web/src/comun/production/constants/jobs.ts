/** Editorial tasks understood by the kit and portable to other assistants. */
export const taskNames = {
  freeform: "Pedido",
  suggest: "Proponer una idea",
  script: "Escribir un guion",
  series: "Preparar una serie",
  edit: "Editar el video",
  compare: "Combinar versiones",
  variants: "Sacar varias piezas",
  stories: "Armar historias",
  carousel: "Armar un carrusel",
  storySlides: "Diseñar historias",
  results: "Leer las estadísticas",
} as const;
export const jobStateNames = {
  queued: "En espera",
  running: "En marcha",
  waiting: "Necesita tu respuesta",
  failed: "No se pudo terminar",
  interrupted: "Se interrumpió",
  cancelling: "Frenando",
  cancelled: "Cancelado",
  completed: "Terminado",
} as const;
export const jobLimits = { request: 6000, message: 2000, preview: 96, captures: 5 };
