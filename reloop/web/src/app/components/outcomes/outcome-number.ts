/** Seventeen significant digits round-trip a finite double without exponent notation. */
const display = new Intl.NumberFormat("es-AR", { maximumSignificantDigits: 17 });
const input = new Intl.NumberFormat("es-AR", { useGrouping: false, maximumSignificantDigits: 17 });

/** Form fields must not contain thousands separators, even after a reload. */
export function outcomeDecimal(value: number, mode: "input" | "display" = "input") {
  return (mode === "input" ? input : display).format(value);
}
