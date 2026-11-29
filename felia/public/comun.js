/* Lo que comparten todas las páginas de Felia. Va primero en el <head>, antes que cualquier otro script.
 *
 * 1. Pasa las preferencias guardadas en el navegador con el nombre viejo (doom_*) al nuevo (felia_*): DOOM pasó a
 *    llamarse Felia el 28/11/2026 y, sin esto, se perderían la vista elegida, el color del dibujo, el nombre y demás.
 * 2. `esc`: la única forma de meter texto en HTML. Antes había once copias, cada una con sus caracteres.
 */
(function migrarPreferenciasDeDoom() {
  const PREFIJO_VIEJO = "doom_";
  const PREFIJO_NUEVO = "felia_";
  for (const almacen of [window.localStorage, window.sessionStorage]) {
    try {
      const viejas = [];
      for (let i = 0; i < almacen.length; i++) {
        const clave = almacen.key(i);
        if (clave && clave.startsWith(PREFIJO_VIEJO)) viejas.push(clave);
      }
      for (const clave of viejas) {
        const nueva = PREFIJO_NUEVO + clave.slice(PREFIJO_VIEJO.length);
        if (almacen.getItem(nueva) === null) almacen.setItem(nueva, almacen.getItem(clave));   // lo nuevo gana: nunca se pisa
        almacen.removeItem(clave);
      }
    } catch (errorDeAlmacen) {
      // Modo privado o almacenamiento bloqueado: la página anda igual, solo sin las preferencias viejas.
      console.warn("comun.js:migrarPreferenciasDeDoom no pudo leer el almacenamiento del navegador", errorDeAlmacen);
    }
  }
})();

(function definirEscape() {
  /** Caracteres que no pueden ir sueltos en HTML, ni en el contenido ni dentro de un atributo. */
  const ENTIDADES_HTML = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

  /**
   * Escapa un texto para meterlo en HTML (contenido o atributo entre comillas simples o dobles).
   * @param {unknown} texto lo que se va a mostrar; `null` y `undefined` quedan vacíos.
   * @returns {string} el texto sin ningún carácter que el navegador pueda leer como HTML.
   */
  window.esc = function esc(texto) {
    return String(texto ?? "").replace(/[&<>"']/g, (caracter) => ENTIDADES_HTML[caracter]);
  };
})();
