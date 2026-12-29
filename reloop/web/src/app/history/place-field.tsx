/** Where a recovered phrase goes when the document changed so much that only the person can tell. */
import { useId } from "react";
import { CHOSEN_FIRST, type Piece, type PieceList, type PiecePlace } from "../../comun/document-pieces.ts";
import { Label, SelectField } from "../../ui/fields.tsx";
import { excerpt } from "./history-model.ts";

const placeKey = (place: PiecePlace) => ("over" in place ? `over:${place.over}` : `before:${place.before}`);

/** Every place of the open document. The chosen opening and closing only change when they are named. */
function placesOf(
  list: PieceList,
  current: readonly Piece[],
  allowBeforeFirst: boolean,
): { place: PiecePlace; label: string }[] {
  const chosenFirst = CHOSEN_FIRST.has(list) && current.length > 0;
  return [
    ...current.flatMap((piece, index) =>
      !allowBeforeFirst && chosenFirst && index === 0
        ? []
        : [{ place: { before: index }, label: `Antes de «${excerpt(piece.text)}»` }],
    ),
    { place: { before: current.length }, label: "Al final" },
    ...current.map((piece, index) => ({ place: { over: index }, label: `En lugar de «${excerpt(piece.text)}»` })),
  ];
}

export function PlaceField({
  allowBeforeFirst = false,
  list,
  current,
  value,
  onChange,
}: {
  list: PieceList;
  allowBeforeFirst?: boolean;
  current: readonly Piece[];
  value: PiecePlace | null;
  onChange: (place: PiecePlace) => void;
}) {
  const id = useId();
  const places = placesOf(list, current, allowBeforeFirst);
  return (
    <div className="grid max-w-md gap-1.5">
      <Label htmlFor={id}>¿Dónde va?</Label>
      <SelectField
        id={id}
        value={value ? placeKey(value) : ""}
        options={[
          { value: "", label: "Elegí el lugar", disabled: true },
          ...places.map(({ place, label }) => ({ value: placeKey(place), label })),
        ]}
        onValueChange={(key) => {
          const chosen = places.find(({ place }) => placeKey(place) === key);
          if (chosen) onChange(chosen.place);
        }}
      />
    </div>
  );
}
