type Series = (number | null)[];
const percentage = new Intl.NumberFormat("es-AR", { maximumSignificantDigits: 6 });

/** Every missing second starts a fresh path. Never rank drops across gaps. */
export function trace(points: Series, length: number) {
  const commands: string[] = [];
  let drop = 0;
  let second = 0;
  for (const [index, value] of points.entries()) {
    if (value === null) continue;
    const previous = points[index - 1];
    const x = (index * 100) / (length - 1);
    const y = 100 - value;
    if (previous == null) {
      commands.push("M" + x + " " + y + "l0 0");
    } else {
      commands.push("L" + x + " " + y);
      if (previous - value > drop) {
        drop = previous - value;
        second = index + 1;
      }
    }
  }
  return { path: commands.join(" "), drop, second };
}

/** Share a 0–100% vertical scale and an absolute second axis, including shorter variants. */
export function RetentionCurve({
  primary,
  other,
  length,
}: {
  primary: Series | undefined;
  other: { title: string; points: Series | undefined } | undefined;
  length: number;
}) {
  const series = [
    { title: "Este video", points: primary, dashed: false },
    { title: other?.title, points: other?.points, dashed: true },
  ].flatMap(({ title, points, dashed }) =>
    points?.length && title ? [{ title, dashed, ...trace(points, length) }] : [],
  );
  return (
    <figure className="mt-5">
      <figcaption className="text-sm font-semibold">Retención por segundo</figcaption>
      <div className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 text-xs text-muted-foreground tabular-nums">
        <div className="flex flex-col justify-between text-right">
          <span>100 %</span>
          <span>50 %</span>
          <span>0 %</span>
        </div>
        <svg
          className="my-1.5 h-24 w-full overflow-visible"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          role="img"
          aria-label={"Retención por segundo del 1 al " + length + ". Valores en la tabla desplegable."}
        >
          <path
            d="M0 0h100M0 50h100M0 100h100"
            stroke="currentColor"
            strokeOpacity=".3"
            vectorEffect="non-scaling-stroke"
          />
          {series.map((item) => (
            <path
              key={String(item.dashed)}
              d={item.path}
              fill="none"
              stroke="currentColor"
              className={item.dashed ? "text-primary" : "text-foreground"}
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeDasharray={item.dashed ? "5 5" : undefined}
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </svg>
        <div className="col-start-2 flex justify-between">
          <span>1 s</span>
          <span>{length} s</span>
        </div>
      </div>
      <ul className="mt-2 space-y-1 text-xs">
        {series.map(({ title, drop, second, dashed }) => (
          <li key={String(dashed)} className="wrap-anywhere">
            <strong className={dashed ? "text-primary" : "text-foreground"}>
              <span
                className={
                  dashed
                    ? "mr-2 inline-block w-5 align-middle border-t-2 border-dashed"
                    : "mr-2 inline-block w-5 align-middle border-t-2"
                }
                aria-hidden="true"
              />
              {title}
            </strong>
            {" · "}
            {drop > 0
              ? "Del segundo " +
                (second - 1) +
                " al " +
                second +
                " bajó " +
                percentage.format(drop) +
                (percentage.format(drop) === "1" ? " punto porcentual." : " puntos porcentuales.")
              : "Sin caídas entre segundos consecutivos medidos."}
          </li>
        ))}
      </ul>
      <p className="mt-1 text-xs text-muted-foreground">
        Se indica la mayor caída de cada serie. Los huecos son segundos sin medición.
      </p>
    </figure>
  );
}
