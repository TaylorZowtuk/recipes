import {
  type FormEvent,
  type ReactNode,
  type Ref,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import {
  BATCH_UNITS,
  type Batch,
  type BatchUnit,
  isBatchQuantity,
  type RatioBasis,
} from "./adjust";
import { kitchenNumber } from "./amount";
import type { EntryAmount } from "./api/client";
import { readNumber } from "./factEdits";

const FIRST_UNIT: Record<RatioBasis, BatchUnit> = { volume: "tbsp", mass: "g" };
const TYPE_A_BATCH = "Type how much to make, from 0.001 to 10,000, such as 6, 1.5 or 1 1/2.";

// The Batch Size a quantity as typed and a unit make, or none unless it's a number the API takes.
function read(text: string, unit: BatchUnit): Batch | undefined {
  const quantity = readNumber(text);
  return quantity !== undefined && isBatchQuantity(quantity) ? { quantity, unit } : undefined;
}

// A Ratio Recipe's Batch Size: how much, as typed, and a unit of its basis. Each change reports the
// Batch Size it makes, or none while what's typed isn't one. `hideLegend` leaves the legend to
// screen readers, for a sheet whose title already says Batch Size.
export function BatchSizeFields({
  basis,
  batch,
  onChange,
  problem,
  input,
  hideLegend = false,
}: {
  basis: RatioBasis;
  batch?: Batch;
  onChange: (batch: Batch | undefined) => void;
  problem?: string;
  input?: Ref<HTMLInputElement>;
  hideLegend?: boolean;
}) {
  const id = useId();
  const [text, setText] = useState(batch ? kitchenNumber(batch.quantity) : "");
  const [unit, setUnit] = useState<BatchUnit>(batch?.unit ?? FIRST_UNIT[basis]);
  const invalid = text.trim() !== "" && !read(text, unit);
  const change = (nextText: string, nextUnit: BatchUnit) => {
    setText(nextText);
    setUnit(nextUnit);
    onChange(read(nextText, nextUnit));
  };
  return (
    <fieldset className="sheet-section batch-size">
      <legend className={hideLegend ? "visually-hidden" : undefined}>Batch Size</legend>
      <div className="edit-pair">
        <div className="edit-field">
          <label htmlFor={`${id}-quantity`}>Amount</label>
          <input
            ref={input}
            id={`${id}-quantity`}
            className="text-input"
            inputMode="decimal"
            autoComplete="off"
            value={text}
            aria-invalid={invalid || !!problem}
            aria-describedby={`${id}-hint${problem ? ` ${id}-problem` : ""}`}
            onChange={(event) => change(event.target.value, unit)}
          />
        </div>
        <div className="edit-field">
          <label htmlFor={`${id}-unit`}>Unit</label>
          <select
            id={`${id}-unit`}
            className="text-input"
            value={unit}
            onChange={(event) => change(text, event.target.value as BatchUnit)}
          >
            {BATCH_UNITS[basis].map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>
        </div>
      </div>
      <p id={`${id}-hint`} className="field-hint">
        Such as 6, 1.5 or 1 1/2.
      </p>
      {problem && (
        <p id={`${id}-problem`} role="alert" className="form-problem">
          {problem}
        </p>
      )}
    </fieldset>
  );
}

// A sheet's form that asks for a Batch Size and hands it on.
// Submitting what isn't a Batch Size says so instead. `focus` gives the amount focus at the start,
// for a form shown in place of what had it.
export function BatchSizeForm({
  basis,
  batch,
  lead,
  submit,
  onSubmit,
  onCancel,
  focus = false,
  hideLegend,
}: {
  basis: RatioBasis;
  batch?: Batch;
  lead?: ReactNode;
  submit: string;
  onSubmit: (batch: Batch) => void;
  onCancel: () => void;
  focus?: boolean;
  hideLegend?: boolean;
}) {
  const [chosen, setChosen] = useState(batch);
  const [problem, setProblem] = useState<string>();
  const input = useRef<HTMLInputElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: only at the start.
  useEffect(() => {
    if (focus) input.current?.focus();
  }, []);
  const send = (event: FormEvent) => {
    event.preventDefault();
    if (chosen) onSubmit(chosen);
    else setProblem(TYPE_A_BATCH);
  };
  return (
    <form onSubmit={send} noValidate>
      {lead && <p className="sheet-lead">{lead}</p>}
      <BatchSizeFields
        basis={basis}
        batch={batch}
        problem={problem}
        input={input}
        hideLegend={hideLegend}
        onChange={(next) => {
          setChosen(next);
          if (next) setProblem(undefined);
        }}
      />
      <div className="sheet-actions">
        <button type="submit" className="button">
          {submit}
        </button>
        <button type="button" className="button button-secondary" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

// The form that asks how much of a Ratio Recipe to make on the day labelled `day`.
export function AskBatch({
  day,
  onPlace,
  ...form
}: {
  basis: RatioBasis;
  day: string;
  onPlace: (amount: EntryAmount) => void;
  onCancel: () => void;
  focus?: boolean;
  hideLegend?: boolean;
}) {
  return (
    <BatchSizeForm
      {...form}
      lead={`How much to make on ${day}?`}
      submit={`Add to ${day}`}
      onSubmit={(batch) => onPlace({ kind: "batch", ...batch })}
    />
  );
}
