import {
  type FormEvent,
  type ReactNode,
  type Ref,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { BATCH_UNITS, type Batch, type BatchUnit, type RatioBasis } from "./adjust";
import { kitchenNumber } from "./amount";
import { readNumber } from "./factEdits";

const FIRST_UNIT: Record<RatioBasis, BatchUnit> = { volume: "tbsp", mass: "g" };
export const TYPE_A_BATCH = "Type how much to make, such as 6, 1.5 or 1 1/2.";

// The Batch Size a quantity as typed and a unit make, or none unless it's a number above 0.
function read(text: string, unit: BatchUnit): Batch | undefined {
  const quantity = readNumber(text);
  return quantity && quantity > 0 && Number.isFinite(quantity) ? { quantity, unit } : undefined;
}

// A Ratio Recipe's Batch Size: how much, as typed, and a unit of its basis. Each change reports the
// Batch Size it makes, or none while what's typed isn't one.
export function BatchSizeFields({
  basis,
  batch,
  onChange,
  problem,
  input,
}: {
  basis: RatioBasis;
  batch?: Batch;
  onChange: (batch: Batch | undefined) => void;
  problem?: string;
  input?: Ref<HTMLInputElement>;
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
      <legend>Batch Size</legend>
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

// A sheet's form that asks for a Batch Size and hands it on, as when a Ratio Recipe goes on a day.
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
}: {
  basis: RatioBasis;
  batch?: Batch;
  lead?: ReactNode;
  submit: string;
  onSubmit: (batch: Batch) => void;
  onCancel: () => void;
  focus?: boolean;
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
