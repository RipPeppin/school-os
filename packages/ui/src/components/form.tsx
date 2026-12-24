/**
 * The one form module (issue 982), on TanStack Form. A screen gives the values as typed, the
 * contract's schema and what to do with the checked value; see docs/design-system.md#forms.
 * Only this file imports TanStack Form (scripts/architecture.test.ts).
 */
import { createFormHook, createFormHookContexts, useSelector } from "@tanstack/react-form";
import type { ParseKeys } from "i18next";
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type FormEvent,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import type * as z from "zod";
import { Checkbox } from "@school-os/ui/components/checkbox";
import { ErrorText } from "@school-os/ui/components/error-text";
import { Field, FieldDescription, FieldLabel } from "@school-os/ui/components/field";
import { Input } from "@school-os/ui/components/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@school-os/ui/components/select";
import { Textarea } from "@school-os/ui/components/textarea";

/** A typed number for a schema: empty is missing, never 0. */
export const typedNumber = (typed: string) => (typed.trim() === "" ? undefined : Number(typed));

type Problems = Partial<Record<string, string>>;
type Words = (issue: z.core.$ZodIssue, typed: unknown) => [ParseKeys, Record<string, unknown>?];

/** Our words for the schema's usual refusals. */
const wordsFor: Words = (issue, typed) => {
  if (typed === undefined || typed === null || (typeof typed === "string" && !typed.trim()))
    return ["form.required"];
  switch (issue.code) {
    case "too_big":
      if (issue.origin === "string") return ["form.tooLong", { count: Number(issue.maximum) }];
      if (issue.origin === "array") return ["form.tooMany", { count: Number(issue.maximum) }];
      return ["form.tooBig", { max: issue.maximum }];
    case "too_small":
      if (issue.origin !== "number") return ["form.required"];
      return [issue.inclusive ? "form.tooSmall" : "form.notAbove", { min: issue.minimum }];
    case "invalid_type":
      return [issue.expected === "int" ? "form.whole" : "form.invalid"];
    case "invalid_format":
      return [issue.format === "datetime" ? "form.date" : "form.invalid"];
    default:
      return ["form.invalid"];
  }
};

const valueAt = (from: unknown, path: readonly PropertyKey[]) =>
  path.reduce<unknown>(
    (at, key) => (typeof at === "object" && at !== null ? Reflect.get(at, key) : undefined),
    from,
  );

type State = {
  /** By field name, the schema's first path segment. Empty until a save is tried. */
  problems: Problems;
  tried: boolean;
  /** A part on screen shows this field's problem; returns the undo. */
  claim: (name: string) => () => void;
};
const FormState = createContext<State | null>(null);
function useFormState() {
  const state = useContext(FormState);
  if (!state) throw new Error("A form part must be inside <Form>.");
  return state;
}

type ControlProps = {
  label: ReactNode;
  help?: ReactNode;
  /** A problem that shows at once, before a save is tried. Also list it in `check`. */
  error?: string | undefined;
  disabled?: boolean;
  className?: string;
};

const { fieldContext, formContext, useFieldContext } = createFormHookContexts();

/** A mistake in words with its status icon; the first one is found by this slot. */
export function Mistake(props: ComponentProps<typeof ErrorText>) {
  return <ErrorText {...props} data-slot="field-error" />;
}

/** The label, help and error of one box, and what ties them to it. */
function Box({
  label,
  help,
  error,
  className,
  horizontal,
  children,
}: ControlProps & {
  horizontal?: boolean;
  children: (box: {
    id: string;
    "aria-invalid": true | undefined;
    "aria-describedby": string | undefined;
  }) => ReactNode;
}) {
  const id = useId();
  const { name } = useFieldContext();
  const { problems, claim } = useFormState();
  useLayoutEffect(() => claim(name), [claim, name]);
  const wrong = error ?? problems[name];
  const described = [help && `${id}-help`, wrong && `${id}-error`].filter(Boolean).join(" ");
  const box = children({
    id,
    "aria-invalid": wrong ? true : undefined,
    "aria-describedby": described || undefined,
  });
  const labelled = (
    <FieldLabel htmlFor={id} className={horizontal ? "font-normal" : undefined}>
      {label}
    </FieldLabel>
  );
  return (
    <Field
      data-invalid={wrong ? true : undefined}
      className={className}
      orientation={horizontal ? "horizontal" : "vertical"}
    >
      {horizontal ? box : labelled}
      {horizontal ? labelled : box}
      {help && <FieldDescription id={`${id}-help`}>{help}</FieldDescription>}
      {wrong && <Mistake id={`${id}-error`}>{wrong}</Mistake>}
    </Field>
  );
}

type InputProps = ControlProps & {
  type?: "text" | "url" | "number" | "date" | "datetime-local";
  onChange?: ((value: string) => void) | undefined;
  inputProps?: Pick<
    ComponentProps<typeof Input>,
    "dir" | "autoComplete" | "inputMode" | "min" | "placeholder" | "required"
  >;
};

function InputControl({ type = "text", onChange, inputProps, ...box }: InputProps) {
  const field = useFieldContext<string>();
  // A date box holds the school's full local time; midnight for a day alone.
  const [length, rest] =
    type === "date" ? [10, "T00:00:00"] : type === "datetime-local" ? [16, ":00"] : [undefined, ""];
  return (
    <Box {...box}>
      {(link) => (
        <Input
          {...link}
          {...inputProps}
          type={type}
          disabled={box.disabled}
          value={field.state.value.slice(0, length)}
          onChange={(e) => {
            const value = e.target.value && `${e.target.value}${rest}`;
            field.handleChange(value);
            onChange?.(value);
          }}
        />
      )}
    </Box>
  );
}

type LongTextProps = ControlProps & {
  rows?: number;
  dir?: "auto";
  onChange?: ((value: string) => void) | undefined;
};

function LongTextControl({ rows, dir, onChange, ...box }: LongTextProps) {
  const field = useFieldContext<string>();
  return (
    <Box {...box}>
      {(link) => (
        <Textarea
          {...link}
          rows={rows}
          dir={dir}
          disabled={box.disabled}
          value={field.state.value}
          onChange={(e) => {
            field.handleChange(e.target.value);
            onChange?.(e.target.value);
          }}
        />
      )}
    </Box>
  );
}

function CheckboxControl(props: ControlProps) {
  const field = useFieldContext<boolean>();
  return (
    <Box {...props} horizontal>
      {(link) => (
        <Checkbox
          {...link}
          {...(props.disabled !== undefined && { disabled: props.disabled })}
          checked={field.state.value}
          onCheckedChange={(checked) => field.handleChange(checked)}
        />
      )}
    </Box>
  );
}

type ChoiceProps = ControlProps & {
  options: { value: string; label: string }[];
  onChange?: ((value: string) => void) | undefined;
};

function ChoiceControl({ options, onChange, ...box }: ChoiceProps) {
  const field = useFieldContext<string>();
  return (
    <Box {...box}>
      {(link) => (
        <Select
          items={options}
          value={field.state.value || null}
          disabled={box.disabled ?? false}
          onValueChange={(value) => {
            if (typeof value !== "string") return;
            field.handleChange(value);
            onChange?.(value);
          }}
        >
          <SelectTrigger {...link} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {options.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </Box>
  );
}

const { useAppForm } = createFormHook({
  fieldContext,
  formContext,
  fieldComponents: { InputControl, LongTextControl, CheckboxControl, ChoiceControl },
  formComponents: {},
});

type Api = ReturnType<typeof useBlankForm>;
/** Only for its type: the parts work on any form's values. */
const useBlankForm = () =>
  useAppForm({ defaultValues: {} as Record<string, unknown>, onSubmitMeta: undefined as unknown });
const ApiContext = createContext<Api | null>(null);
function useApi() {
  const api = useContext(ApiContext);
  if (!api) throw new Error("A form part must be inside <Form>.");
  return api;
}

type Named = { name: string };

function Text({ name, ...props }: Named & Omit<InputProps, "type"> & { type?: "url" }) {
  const { AppField } = useApi();
  return <AppField name={name}>{(f) => <f.InputControl {...props} />}</AppField>;
}
/** A number as typed; turn it into one with `typedNumber` in `toInput`. */
function NumberBox({ name, inputProps, ...props }: Named & Omit<InputProps, "type">) {
  const { AppField } = useApi();
  return (
    <AppField name={name}>
      {(f) => (
        <f.InputControl
          {...props}
          type="number"
          inputProps={{ inputMode: "numeric", ...inputProps }}
        />
      )}
    </AppField>
  );
}
function DateTime({ name, ...props }: Named & InputProps) {
  const { AppField } = useApi();
  return (
    <AppField name={name}>
      {(f) => <f.InputControl {...props} type={props.type ?? "datetime-local"} />}
    </AppField>
  );
}
function LongText({ name, ...props }: Named & LongTextProps) {
  const { AppField } = useApi();
  return <AppField name={name}>{(f) => <f.LongTextControl {...props} />}</AppField>;
}
function CheckboxPart({ name, ...props }: Named & ControlProps) {
  const { AppField } = useApi();
  return <AppField name={name}>{(f) => <f.CheckboxControl {...props} />}</AppField>;
}
function Choice({ name, ...props }: Named & ChoiceProps) {
  const { AppField } = useApi();
  return <AppField name={name}>{(f) => <f.ChoiceControl {...props} />}</AppField>;
}

/**
 * A screen's own control (a list, attachments). It reads `values`, writes with `set`, marks its
 * wrong boxes `aria-invalid` or shows a `Mistake`, so the first mistake can be found.
 */
function Control({
  name,
  children,
}: Named & { children: (state: { error: string | undefined; tried: boolean }) => ReactNode }) {
  const { problems, tried, claim } = useFormState();
  useLayoutEffect(() => claim(name), [claim, name]);
  return children({ error: problems[name], tried });
}

const BOXES =
  "input:not([type=hidden], [type=file]), textarea, [contenteditable=true], [role=combobox], [role=checkbox], a[href]";

/** Focuses the first mistake as the screen orders them. */
function focusFirstMistake(form: HTMLFormElement) {
  let at = form.querySelector<HTMLElement>('[aria-invalid="true"], [data-slot="field-error"]');
  // A message rather than a box: the nearest box around it.
  while (at && at !== form && !at.matches(BOXES)) {
    const near: HTMLElement | null = at.querySelector(`:is(${BOXES}):not(:disabled)`);
    at = near ?? at.parentElement;
  }
  at?.focus();
  // Focusing alone can leave the label above a dialog's edge.
  at?.closest('[data-slot="field"]')?.scrollIntoView({ block: "nearest" });
}

export function useSchoolForm<Values extends Record<string, unknown>, Output, Meta = never>({
  values,
  schema,
  toInput,
  onSubmit,
  check,
}: {
  /** The starting values as typed (text for numbers). Only the first ones count. */
  values: Values;
  schema: z.ZodType<Output>;
  /** What is typed, as the schema takes it. */
  toInput: (values: Values) => unknown;
  /**
   * Return the save's promise: until it settles, another save is ignored. `unchanged()` says the
   * form still holds what this save sent, for a form that stays mounted when closed.
   */
  onSubmit: (checked: Output, meta: Meta | undefined, unchanged: () => boolean) => unknown;
  /** Rules the schema doesn't have, as words by field. */
  check?: (values: Values) => Partial<Record<keyof Values & string, string | undefined>>;
}) {
  const { t } = useTranslation();
  // Held: TanStack swaps new defaults into an untouched form, so a refresh would change it.
  const [first, setFirst] = useState<Record<string, unknown>>(() => values);
  const running = useRef(false);
  const [refusals, setRefusals] = useState(0);
  const element = useRef<HTMLFormElement>(null);

  const validate = (typed: Values) => {
    const input = toInput(typed);
    const result = schema.safeParse(input);
    const problems: Problems = {};
    for (const issue of result.success ? [] : result.error.issues) {
      // A nested problem goes to the box that holds it: `graded.dueAt` is the `dueAt` box.
      const own = issue.path.find((key) => typeof key === "string" && key in typed);
      const name = String(own ?? issue.path[0] ?? "");
      const [key, options] = wordsFor(issue, valueAt(input, issue.path));
      problems[name] ??= String(t(key, options ?? {}));
    }
    for (const [name, problem] of Object.entries(check?.(typed) ?? {}))
      if (typeof problem === "string") problems[name] = problem;
    return { result, problems, ok: result.success && Object.keys(problems).length === 0 };
  };

  const api = useAppForm({
    defaultValues: first,
    onSubmitMeta: undefined as unknown,
    onSubmit: async ({ value, meta }) => {
      const { result, ok } = validate(value as Values);
      if (!ok || !result.success) {
        setRefusals((n) => n + 1);
        return;
      }
      const sent = JSON.stringify(value);
      await onSubmit(
        result.data,
        meta as Meta | undefined,
        () => JSON.stringify(api.state.values) === sent,
      );
    },
  });
  const typed = useSelector(api.store, (s) => s.values) as Values;
  const tried = useSelector(api.store, (s) => s.submissionAttempts > 0);

  useEffect(() => {
    if (refusals && element.current) focusFirstMistake(element.current);
  }, [refusals]);

  const submit = (meta?: Meta) => {
    if (running.current) return;
    running.current = true;
    void api
      .handleSubmit(meta)
      // The screen's mutation keeps a failed save's error and shows it.
      .catch(() => {})
      .finally(() => {
        running.current = false;
      });
  };

  type Name<T> = { [K in keyof Values]: Values[K] extends T ? K : never }[keyof Values] & string;
  /** A part that only takes the fields holding its kind of value. */
  type Part<P, T> = (props: Omit<P, "name"> & { name: Name<T> }) => ReactNode;
  return {
    values: typed,
    set: <K extends keyof Values & string>(name: K, value: Values[K]) =>
      api.setFieldValue(name, value as never),
    tried,
    submit,
    isDirty: () => api.state.isDirty,
    /** For a form that stays on screen once sent: back to an untried form with these values. */
    reset: (next: Values) => {
      setFirst(next);
      api.reset(next);
    },
    Text: Text as Part<ComponentProps<typeof Text>, string>,
    Number: NumberBox as Part<ComponentProps<typeof NumberBox>, string>,
    DateTime: DateTime as Part<ComponentProps<typeof DateTime>, string>,
    LongText: LongText as Part<ComponentProps<typeof LongText>, string>,
    Checkbox: CheckboxPart as Part<ComponentProps<typeof CheckboxPart>, boolean>,
    Choice: Choice as Part<ComponentProps<typeof Choice>, string>,
    Control: Control as Part<ComponentProps<typeof Control>, unknown>,
    /** For `<Form>`. */
    // Read as <Form> renders, so `check` may use what the screen works out after this hook.
    internal: { api, tried, element, problems: () => (tried ? validate(typed).problems : {}) },
  };
}

type Internal = {
  api: Api;
  problems: () => Problems;
  tried: boolean;
  element: React.RefObject<HTMLFormElement | null>;
};

export function Form({
  of,
  onSubmit,
  children,
  ...props
}: Omit<ComponentProps<"form">, "onSubmit" | "ref"> & {
  of: { internal: Internal; submit: () => void };
  /** For a screen that must pass something to its own `onSubmit`: call `submit(meta)` here. */
  onSubmit?: () => void;
}) {
  const { api, tried, element } = of.internal;
  const problems = of.internal.problems();
  const [shown, setShown] = useState<readonly string[]>([]);
  const [claim] = useState(() => (name: string) => {
    setShown((all) => [...all, name]);
    return () => setShown((all) => all.toSpliced(all.indexOf(name), 1));
  });
  // Nothing on screen claims these: still say them.
  const unmatched = [
    ...new Set(Object.entries(problems).flatMap(([n, p]) => (p && !shown.includes(n) ? [p] : []))),
  ];
  return (
    <ApiContext value={api}>
      <FormState value={{ problems, tried, claim }}>
        <form
          {...props}
          ref={element}
          noValidate
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            e.stopPropagation();
            if (onSubmit) onSubmit();
            else of.submit();
          }}
        >
          {children}
          {unmatched.map((problem) => (
            <Mistake key={problem}>{problem}</Mistake>
          ))}
        </form>
      </FormState>
    </ApiContext>
  );
}
