/** A text of the script that is written here and pasted somewhere else (the post's description, the message to who comments). */
import { Copy } from "lucide-react";
import { Button } from "../../../ui/button.tsx";
import { AutoGrowTextarea, Label } from "../../../ui/fields.tsx";

/** Its name, the box and «Copiar». */
export function CopyableText({
  label,
  copyLabel,
  placeholder,
  value,
  online,
  onChange,
  onCommit,
  onCopy,
}: {
  label: string;
  copyLabel: string;
  placeholder: string;
  value: string;
  online: boolean;
  onChange: (text: string) => void;
  onCommit: () => void;
  onCopy: () => void;
}) {
  return (
    <div className="grid content-start gap-2">
      <Label>{label}</Label>
      <AutoGrowTextarea
        // it sits in the flow of the page: it is read whole, without a scroll of its own
        className="max-h-none"
        aria-label={label}
        placeholder={placeholder}
        disabled={!online}
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
        onBlur={onCommit}
      />
      <Button variant="outline" size="sm" className="w-fit" disabled={!value.trim()} onClick={onCopy}>
        <Copy />
        {copyLabel}
      </Button>
    </div>
  );
}
