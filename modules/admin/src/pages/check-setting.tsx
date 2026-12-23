import { useId } from "react";
import { Checkbox } from "@school-os/ui/components/checkbox";

/** One on-off school setting with a line that says what it does. */
export function CheckSetting({
  label,
  help,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  help: string;
  checked: boolean;
  disabled: boolean;
  onChange: (on: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="flex items-start gap-2 text-sm">
      <Checkbox
        id={id}
        aria-describedby={`${id}-help`}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onChange}
      />
      <div className="large-text:min-w-0">
        <label htmlFor={id} className="font-medium">
          {label}
        </label>
        <p id={`${id}-help`} className="text-muted-foreground">
          {help}
        </p>
      </div>
    </div>
  );
}
