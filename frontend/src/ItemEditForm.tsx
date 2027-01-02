import {
  createContext,
  type FormEvent,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import type { DifficultyChoice } from "./addRecipe";
import { kitchenNumber } from "./amount";
import {
  api,
  type Collection,
  type FdcFood,
  type FdcPortion,
  type Recipe,
  type SubstituteDraft,
} from "./api/client";
import {
  type Built,
  type CanonicalPick,
  canChooseWeight,
  canonicalNote,
  defaultFrom,
  difficultyEdit,
  FOOD_SEARCH,
  type FoodPick,
  foodOf,
  foodQuery,
  type LineDraft,
  type LineEdit,
  type LineOf,
  lineDraft,
  lineEdit,
  lineName,
  lineOf,
  MAX_SUBSTITUTES,
  needsFood,
  newSubstitute,
  pickKey,
  portionMisfit,
  renamed,
  type SubstituteEntry,
  type SubstituteLine,
  stepDraft,
  stepEdit,
  stepRows,
  substituteDrafts,
  substituteEntry,
  substituteName,
  substitutionEdit,
  withWording,
} from "./factEdits";
import { DifficultyField } from "./RecipeFields";
import { type FactEdit, itemRecipe, ownerOf, type ReviewItem } from "./review";
import { alphabetical, titleMatches } from "./titleSearch";

type Kitchen = Pick<Collection, "canonical_ingredients" | "kitchen_settings" | "wordings">;

// Saves the edit, answering why it wasn't saved, or null once it was or the recipe changed
// elsewhere, when the sheet closes.
export type SaveEdit = (edit: FactEdit) => Promise<string | null>;

type FormProps = {
  item: ReviewItem;
  recipe: Recipe;
  collection: Kitchen;
  disabled: boolean;
  note?: ReactNode;
  onSave: SaveEdit;
  onCancel: () => void;
};

// Whether the item has facts an editor can edit: a line always, the Original's or Our Version's,
// one of the Original's steps with portions or timers, substitutions while there are any, and the
// Difficulty.
export function canEdit(item: ReviewItem, recipe: Recipe): boolean {
  const { owner, ours } = ownerOf(item.id);
  // Our Version's steps and substitutions are edited in Our Version itself.
  if (ours) return item.kind === "line";
  switch (item.kind) {
    case "difficulty":
    case "line":
      return true;
    case "substitutions":
      return !!recipe.facts.ingredients[owner]?.substitutions?.items.length;
    case "step": {
      const rows = stepRows(recipe, owner);
      return rows.portions.length + rows.timers.length > 0;
    }
  }
}

// The line a line item's form edits, with its text and facts as the item's version shows them. An
// Our Version line's id is its item's (`our_version.i1`), which the edit names it by.
export function itemLine(item: ReviewItem, recipe: Recipe): LineOf {
  const { owner, seen } = itemRecipe(item, recipe);
  return { ...lineOf(seen, owner), id: ownerOf(item.id).ours ? item.id : owner };
}

// The edit form for the item's kind, in place of its detail in the same sheet.
export function ItemEditForm(props: FormProps) {
  const { owner } = ownerOf(props.item.id);
  switch (props.item.kind) {
    case "difficulty":
      return <DifficultyForm {...props} />;
    case "substitutions":
      return <SubstitutionsForm lineId={owner} {...props} />;
    case "line":
      return <LineForm line={itemLine(props.item, props.recipe)} {...props} />;
    case "step":
      return <StepForm stepId={owner} {...props} />;
  }
}

type Problem = { problem: string; field?: string };

// Why the last Save didn't save, by the id of the text that says so, and the field at fault.
const ProblemOf = createContext<{ id: string; field?: string } | null>(null);

function useSave<E>(onSave: (edit: E) => Promise<string | null>) {
  const [problem, setProblem] = useState<Problem | null>(null);
  const [saving, setSaving] = useState(false);
  const id = useId();
  const save = async (built: Built<E>) => {
    if ("problem" in built) return setProblem(built);
    setProblem(null);
    setSaving(true);
    const refused = await onSave(built.edit);
    setSaving(false);
    setProblem(refused === null ? null : { problem: refused });
  };
  // A problem with a field at fault brings that field into view, focused.
  useEffect(() => {
    if (problem?.field)
      document.querySelector<HTMLElement>(`[aria-describedby~="${id}"][aria-invalid]`)?.focus();
  }, [problem, id]);
  const shown = problem && (
    <p id={id} role="alert" className="form-problem item-edit-problem">
      {problem.problem}
    </p>
  );
  return { problem: problem && { id, field: problem.field }, shown, saving, save };
}

// The offline or paused note, pinned with the buttons it explains, which it describes.
function Note({ id, note }: { id: string; note: ReactNode }) {
  return (
    <div id={id} className="item-edit-note">
      {note}
    </div>
  );
}

// The form, its first field focused as it opens, with Cancel and Save pinned at the sheet's foot,
// and above them any offline or paused note and why the last Save didn't save.
function EditForm<E>({
  build,
  onSave,
  onCancel,
  disabled,
  note,
  submit = "Save",
  children,
}: {
  build: () => Built<E>;
  onSave: (edit: E) => Promise<string | null>;
  submit?: string;
  children: ReactNode;
} & Pick<FormProps, "onCancel" | "disabled" | "note">) {
  const form = useRef<HTMLFormElement>(null);
  const { problem, shown, saving, save } = useSave(onSave);
  const noteId = useId();
  useEffect(() => {
    // The form opens at the sheet's top, wherever what it replaced was scrolled to.
    form.current?.closest("dialog")?.scrollTo(0, 0);
    form.current?.querySelector<HTMLElement>("input, textarea")?.focus();
  }, []);
  useSheetFoot(form);
  return (
    <ProblemOf value={problem}>
      <form
        ref={form}
        className="review-form item-edit"
        noValidate
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          save(build());
        }}
      >
        {children}
        <div className="sheet-actions">
          {note && <Note id={noteId} note={note} />}
          {shown}
          <button type="button" className="button button-secondary" onClick={onCancel}>
            Cancel
          </button>
          <button
            type="submit"
            className="button"
            disabled={disabled || saving}
            aria-describedby={note ? noteId : undefined}
          >
            {saving ? "Saving…" : submit}
          </button>
        </div>
      </form>
    </ProblemOf>
  );
}

// The height of the form's foot, Cancel and Save with any note or problem beside them, in
// --sheet-foot, so a focused field scrolls clear of all of it. WebKit doesn't scroll a field that's
// already in the sheet's scroll area, so one the foot covers, on focus or as the foot grows, is
// scrolled clear here. Without ResizeObserver the CSS falls back to the buttons' height.
function useSheetFoot(host: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const element = host.current;
    const foot = element?.querySelector<HTMLElement>(".sheet-actions");
    if (!element || !foot) return;
    const keepClear = () => {
      const field = document.activeElement;
      if (!(field instanceof HTMLElement) || !element.contains(field) || foot.contains(field))
        return;
      // A choice's radio is hidden, so its label is what must show.
      const target = (field.matches("input[type=radio]") && field.closest("label")) || field;
      if (target.getBoundingClientRect().bottom > foot.getBoundingClientRect().top)
        target.scrollIntoView({ block: "nearest" });
    };
    element.addEventListener("focusin", keepClear);
    const observer =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(() => {
            element.style.setProperty("--sheet-foot", `${foot.offsetHeight}px`);
            keepClear();
          });
    observer?.observe(foot);
    return () => {
      element.removeEventListener("focusin", keepClear);
      observer?.disconnect();
    };
  }, [host]);
}

// A field, described by its hint, any hint it shares (`describedBy`), and the last Save's problem
// when that names this field, by its `name`, else its label.
function Field({
  label,
  name = label,
  value,
  onChange,
  hint,
  describedBy,
  decimal = false,
}: {
  label: string;
  name?: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string;
  describedBy?: string;
  decimal?: boolean;
}) {
  const id = useId();
  const problem = useContext(ProblemOf);
  const invalid = !!problem && problem.field === name;
  const described = [hint && `${id}-hint`, describedBy, invalid && problem.id].filter(Boolean);
  return (
    <div className="edit-field">
      <label htmlFor={id}>{label}</label>
      {hint && (
        <p id={`${id}-hint`} className="field-hint">
          {hint}
        </p>
      )}
      <input
        id={id}
        className="text-input"
        autoComplete="off"
        inputMode={decimal ? "decimal" : undefined}
        aria-describedby={described.length ? described.join(" ") : undefined}
        aria-invalid={invalid || undefined}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

function Choice({
  group,
  checked,
  onChange,
  children,
}: {
  group: string;
  checked: boolean;
  onChange: () => void;
  children: ReactNode;
}) {
  return (
    <label className="choice">
      <input
        type="radio"
        className="visually-hidden"
        name={group}
        checked={checked}
        onChange={onChange}
      />
      <span className="choice-text">{children}</span>
    </label>
  );
}

type LineFormProps = Pick<FormProps, "collection" | "disabled" | "note" | "onCancel"> & {
  line: LineOf;
  // Where the form starts, else at the line's own fields.
  start?: LineDraft;
  // Whether the line must be given a Canonical Ingredient, as a line Our Version adds must.
  required?: boolean;
  submit?: string;
  onSave: (edit: LineEdit, draft: LineDraft) => Promise<string | null>;
};

// A line's edit form: its amount, unit, name, preparation and comment, Canonical Ingredient, FDC
// food, portion and weight. A Review line edit saves it, and so does an Our Version line.
export function LineForm({
  line,
  start,
  required = false,
  collection,
  onSave,
  ...props
}: LineFormProps) {
  const [draft, setDraft] = useState(() => start ?? lineDraft(line));
  const set = (patch: Partial<LineDraft>) => setDraft((was) => ({ ...was, ...patch }));
  const weight = useId();
  const amountHint = useId();
  // What saving sends, which picks a Canonical Ingredient once the name's wording changed.
  const saved = withWording(line, draft, collection);
  const pickedFor = pickKey(line, saved.canonical);
  const parse = line.facts?.parse;
  const unit = draft.unit.trim() || null;
  // The unit's kind as the parser read it, while the unit is as it read it.
  const unitKind = parse && parse.unit === unit ? parse.unit_kind : null;
  return (
    <EditForm
      build={() =>
        required && saved.canonical.kind === "keep"
          ? { problem: "Choose the line’s Canonical Ingredient.", field: CANONICAL_SEARCH }
          : lineEdit(line, saved)
      }
      onSave={(edit) => onSave(edit, draft)}
      {...props}
    >
      <fieldset className="sheet-section">
        <legend>Line</legend>
        <div className="edit-pair">
          <Field
            label="Amount"
            decimal
            describedBy={amountHint}
            value={draft.low}
            onChange={(low) => set({ low })}
          />
          <Field
            label="Up to"
            decimal
            describedBy={amountHint}
            value={draft.high}
            onChange={(high) => set({ high })}
          />
        </div>
        <p id={amountHint} className="field-hint">
          Such as 2, 1.5 or 1 1/2. Leave it empty for none, as in “to taste”.
        </p>
        <Field label="Unit" value={draft.unit} onChange={(unit) => set({ unit })} />
        <Field label="Name" value={draft.name} onChange={(name) => set({ name })} />
        <Field
          label="Preparation"
          value={draft.preparation}
          onChange={(preparation) => set({ preparation })}
        />
        <Field label="Comment" value={draft.comment} onChange={(comment) => set({ comment })} />
      </fieldset>
      <CanonicalPicker
        currentId={line.facts?.match?.canonical_id}
        collection={collection}
        pick={saved.canonical}
        required={required}
        reach={canonicalNote(saved, collection)}
        renamed={renamed(line, draft.name)}
        onPick={(canonical) => set({ canonical })}
      />
      {needsFood(line, saved.canonical) && (
        <FoodPicker
          // A new Canonical Ingredient pick starts the food's search afresh.
          key={pickedFor}
          of="line"
          current={lineDraft(line).food}
          food={foodOf(line, saved)}
          startQuery={foodQuery(line, saved.canonical, collection)}
          defaultFrom={defaultFrom(line, saved.canonical)}
          unit={unit}
          unitKind={unitKind}
          hasAmount={draft.low.trim() !== ""}
          onPick={(food) => set({ food, foodFor: pickedFor })}
        >
          {canChooseWeight(line, saved) && (
            <fieldset className="sheet-section">
              <legend>Weight</legend>
              <div className="choices">
                <Choice
                  group={weight}
                  checked={!draft.keepWeight}
                  onChange={() => set({ keepWeight: false })}
                >
                  Convert to a weight
                </Choice>
                <Choice
                  group={weight}
                  checked={draft.keepWeight === true}
                  onChange={() => set({ keepWeight: true })}
                >
                  Keep the written unit
                </Choice>
              </div>
            </fieldset>
          )}
        </FoodPicker>
      )}
    </EditForm>
  );
}

const CANONICAL_SEARCH = "Find or create one";
const SHOWN_MATCHES = 6;

// Keep the line's Canonical Ingredient (`currentId`), pick it again, pick another found by name, or
// create one from the search, and under the choices, what the pick reaches. Picking it again shares
// it with every line worded like this one, which retries the recipes an earlier save couldn't
// update. A renamed line can't keep it, but may pick it again, and a `required` one, or a
// substitute added, has none to keep.
function CanonicalPicker({
  currentId,
  of = "line",
  searchName,
  collection,
  pick,
  reach,
  renamed,
  required,
  onPick,
}: {
  currentId: string | undefined;
  of?: "line" | "substitute";
  // The search field's name, which a problem names it by, else its label.
  searchName?: string;
  collection: Kitchen;
  pick: CanonicalPick;
  reach: string | null;
  renamed: boolean;
  required: boolean;
  onPick: (pick: CanonicalPick) => void;
}) {
  const group = useId();
  const categories = useId();
  const [query, setQuery] = useState("");
  const all = collection.canonical_ingredients;
  const current = all.find((c) => c.id === currentId);
  const q = query.trim();
  const found = q
    ? all
        .filter((c) => c.id !== currentId && titleMatches(c.name, q))
        .sort((a, b) => alphabetical(a.name, b.name))
        .slice(0, SHOWN_MATCHES)
    : [];
  const picked = pick.kind === "existing" && all.find((c) => c.id === pick.id);
  const offered = current && current !== picked ? [current, ...found] : found;
  const shown = picked && !offered.includes(picked) ? [picked, ...offered] : offered;
  const exact = all.some((c) => alphabetical(c.name, q) === 0);
  return (
    <fieldset className="sheet-section">
      <legend>Canonical Ingredient</legend>
      <Field
        label={CANONICAL_SEARCH}
        name={searchName}
        hint="Search the Canonical Ingredients by name."
        value={query}
        onChange={setQuery}
      />
      {(renamed || required) && (
        <p className="field-hint item-edit-found">
          {renamed
            ? "The name’s wording changed, so choose its Canonical Ingredient."
            : `Choose the ${of}’s Canonical Ingredient.`}
        </p>
      )}
      <div className="choices">
        {!renamed && !required && (
          <Choice
            group={group}
            checked={pick.kind === "keep"}
            onChange={() => onPick({ kind: "keep" })}
          >
            {current ? `Keep ${current.name}` : "Keep none"}
          </Choice>
        )}
        {shown.map((c) => (
          <Choice
            key={c.id}
            group={group}
            checked={pick.kind === "existing" && pick.id === c.id}
            onChange={() => onPick({ kind: "existing", id: c.id })}
          >
            {c.name}
          </Choice>
        ))}
        {(pick.kind === "new" || (q && !exact)) && (
          <Choice
            group={group}
            checked={pick.kind === "new"}
            onChange={() => onPick({ kind: "new", name: q, family: "", storeCategoryId: "" })}
          >
            New: {pick.kind === "new" ? pick.name || "…" : q}
          </Choice>
        )}
      </div>
      <p role="status" className={reach ? "review-note item-edit-reach" : "visually-hidden"}>
        {reach}
      </p>
      {q && shown.length === 0 && exact === false && (
        <p className="field-hint item-edit-found">No Canonical Ingredient is named “{q}”.</p>
      )}
      {pick.kind === "new" && (
        <div className="item-edit-new">
          <Field
            label="New name"
            value={pick.name}
            onChange={(name) => onPick({ ...pick, name })}
          />
          <Field
            label="Family"
            hint="A lowercase word that groups it, such as rice or dairy."
            value={pick.family}
            onChange={(family) => onPick({ ...pick, family })}
          />
          <fieldset className="sheet-section">
            <legend>Store Category</legend>
            <div className="choices">
              {collection.kitchen_settings.store_categories.map((category) => (
                <Choice
                  key={category.id}
                  group={categories}
                  checked={pick.storeCategoryId === category.id}
                  onChange={() => onPick({ ...pick, storeCategoryId: category.id })}
                >
                  {category.name}
                </Choice>
              ))}
            </div>
          </fieldset>
        </div>
      )}
    </fieldset>
  );
}

const SEARCH_PAUSE_MS = 300;

type FoodSearch =
  | { state: "idle" | "searching" | "failed" }
  | { state: "found"; foods: FdcFood[]; defaultId: number | null };

// The FDC foods for the query, searched once typing pauses, for 2 to 60 characters, with the line's
// unit and whether it has an amount, so the API says which portions fit. Until a search is answered, each also asks for the
// line's own food and `canonical`'s default food. `known` keeps every food found, by its line.
function useFoodSearch(
  query: string,
  canonical: string | undefined,
  own: number | undefined,
  { unit, unit_kind, amount }: FoodLine,
) {
  const q = query.trim();
  const searchable = q.length >= 2 && q.length <= 60;
  const line = lineKey({ unit, unit_kind, amount });
  // Set once a search is answered, so later ones don't make the API read the Collection again.
  const answered = useRef(false);
  const [result, setResult] = useState<{ q: string; search: FoodSearch }>();
  const [known, setKnown] = useState(() => new Map<number, { food: FdcFood; line: string }>());
  useEffect(() => {
    if (!searchable) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      let search: FoodSearch = { state: "failed" };
      const first = !answered.current;
      const named = {
        ...(first && canonical !== undefined && { canonical }),
        ...(first && own !== undefined && { fdc_id: own }),
        unit,
        ...(unit_kind && { unit_kind }),
        ...(!amount && { amount }),
      };
      try {
        const { data } = await api.GET("/api/fdc/foods", {
          params: { query: { q, ...named } },
          signal: controller.signal,
        });
        if (data) {
          search = { state: "found", foods: data.foods, defaultId: data.default_fdc_id };
          const found = data.foods.map((food) => [food.fdc_id, { food, line }] as const);
          setKnown((was) => new Map([...was, ...found]));
          if (!controller.signal.aborted) answered.current = true;
        }
      } catch {}
      if (!controller.signal.aborted) setResult({ q, search });
    }, SEARCH_PAUSE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [q, searchable, canonical, own, unit, unit_kind, amount, line]);
  const search: FoodSearch = !searchable
    ? { state: "idle" }
    : result?.q === q
      ? result.search
      : { state: "searching" };
  return { search, known, line };
}

// The line's unit as the food search sends it, empty for none, the parser's kind for it while
// it's as the parser read it, and whether the line has an amount.
type FoodLine = { unit: string; unit_kind: "mass" | "volume" | "count" | null; amount: boolean };
const lineKey = ({ unit, unit_kind, amount }: FoodLine) =>
  `${amount ? "" : "no amount "}${unit_kind ?? ""} ${unit}`;

const DATASETS = { foundation: "Foundation", sr_legacy: "SR Legacy" } as const;

const portionLabel = (p: FdcPortion) =>
  `${kitchenNumber(p.amount)} ${p.unit}${p.modifier ? `, ${p.modifier}` : ""} (${kitchenNumber(p.gram_weight)} g)`;

const converts = (p: FdcPortion) => p.density_g_per_ml !== null || p.grams_per_count !== null;

// The FDC food (required, the closest where none fits) and FDC portion (optional; without one, or
// with one that doesn't fit the line's unit, there's no weight) of a line or of its substitute,
// searched from `startQuery`, then `children`, the line's Weight choice the portion gives.
function FoodPicker({
  of,
  searchName,
  current,
  food,
  startQuery,
  defaultFrom,
  unit,
  unitKind,
  hasAmount,
  onPick,
  children,
}: {
  of: "line" | "substitute";
  // The search field's name, which a problem names it by, else its label.
  searchName?: string;
  current: FoodPick;
  food: FoodPick;
  startQuery: string;
  defaultFrom: string | undefined;
  unit: string | null;
  unitKind: "mass" | "volume" | "count" | null;
  hasAmount: boolean;
  onPick: (food: FoodPick) => void;
  children?: ReactNode;
}) {
  const foods = useId();
  const portions = useId();
  const [query, setQuery] = useState(startQuery);
  const { search, known, line } = useFoodSearch(query, defaultFrom, current?.fdcId, {
    unit: unit ?? "",
    unit_kind: unitKind,
    amount: hasAmount,
  });
  const found = search.state === "found" ? search.foods : [];
  const defaultId = search.state === "found" ? search.defaultId : null;
  // The default food the picker chose, which it announces.
  const [chose, setChose] = useState<number>();
  useEffect(() => {
    if (defaultId === null || food) return;
    setChose(defaultId);
    onPick({ fdcId: defaultId, portionId: null, converts: false });
  }, [defaultId, food, onPick]);
  const pinned = [food?.fdcId, current?.fdcId].filter(
    (id, n, ids): id is number =>
      id !== undefined && ids.indexOf(id) === n && !found.some((f) => f.fdc_id === id),
  );
  const shown = [...pinned, ...found.map((f) => f.fdc_id)];
  const chosen = food && known.get(food.fdcId);
  const portion = chosen?.food.portions.find((p) => p.id === food?.portionId);
  // Only a search for the line's unit and amount as they now are says whether the portion fits it.
  const misfit = portion && chosen?.line === line && portionMisfit(unit, portion, of);
  const named = (id: number) => {
    const found = known.get(id)?.food;
    return found
      ? `${found.description} · ${DATASETS[found.dataset]}`
      : `The ${of}’s current FDC food (its name loads when you’re online)`;
  };
  // FDC describes some foods alike, so those carry their FDC ids too.
  const label = (id: number) =>
    shown.filter((other) => named(other) === named(id)).length > 1
      ? `${named(id)} · FDC ${id}`
      : named(id);
  const said =
    search.state === "failed"
      ? "Couldn’t search the FDC foods. Check you’re online."
      : search.state === "found" && found.length === 0
        ? "No FDC food matches that."
        : "";
  const counted =
    search.state === "found" && found.length > 0
      ? `${found.length} FDC ${found.length === 1 ? "food" : "foods"} found.${
          chose === defaultId && food?.fdcId === chose
            ? ` Chose ${label(chose)}, the food the Collection gives this Canonical Ingredient.`
            : ""
        }`
      : "";
  return (
    <fieldset className="sheet-section">
      <legend>FDC food</legend>
      <Field
        label={FOOD_SEARCH}
        name={searchName}
        hint="Search the FDC foods by name. Where none really fits, choose the closest."
        value={query}
        onChange={setQuery}
      />
      {search.state === "searching" && (
        <p aria-hidden="true" className="field-hint item-edit-found">
          Searching the FDC foods…
        </p>
      )}
      <p role="status" className={said ? "field-hint item-edit-found" : "visually-hidden"}>
        {said || counted}
      </p>
      <div className="choices">
        {shown.map((id) => (
          <Choice
            key={id}
            group={foods}
            checked={food?.fdcId === id}
            onChange={() =>
              onPick(
                id === current?.fdcId ? current : { fdcId: id, portionId: null, converts: false },
              )
            }
          >
            {label(id)}
          </Choice>
        ))}
      </div>
      {food && (
        <fieldset className="sheet-section">
          <legend>Portion</legend>
          <div className="choices">
            {chosen
              ? chosen.food.portions.map((p) => (
                  <Choice
                    key={p.id}
                    group={portions}
                    checked={food.portionId === p.id}
                    onChange={() => onPick({ ...food, portionId: p.id, converts: converts(p) })}
                  >
                    {portionLabel(p)}
                  </Choice>
                ))
              : food.portionId !== null && (
                  <Choice group={portions} checked onChange={() => {}}>
                    The {of}’s current portion
                  </Choice>
                )}
            <Choice
              group={portions}
              checked={food.portionId === null}
              onChange={() => onPick({ ...food, portionId: null, converts: false })}
            >
              No portion
            </Choice>
          </div>
          <p role="status" className={misfit ? "review-note" : "visually-hidden"}>
            {misfit}
          </p>
          {of === "line" ? (
            <p className="field-hint">
              Without a portion, the line has no weight or nutrition. Every line worded and prepared
              like this one, in every recipe, gets this food, and this portion where it fits that
              line’s unit; a line no portion fits gets an Enrichment Issue asking for one. A matched
              line prepared another way (cooked, juiced) keeps its own food, and if its Canonical
              Ingredient changes, gets an Enrichment Issue asking for one.
            </p>
          ) : (
            <p className="field-hint">
              Without a portion, the substitute has no weight or nutrition. This changes only this
              substitute.
            </p>
          )}
        </fieldset>
      )}
      {children}
    </fieldset>
  );
}

function StepForm({ stepId, recipe, ...props }: FormProps & { stepId: string }) {
  const rows = stepRows(recipe, stepId);
  const [draft, setDraft] = useState(() => stepDraft(recipe, stepId));
  const portionsHint = useId();
  return (
    <EditForm build={() => stepEdit(stepId, draft)} {...props}>
      {rows.portions.length > 0 && (
        <fieldset className="sheet-section">
          <legend>Step Portions</legend>
          <p id={portionsHint} className="field-hint">
            How much of each line this step uses: 1 is all of it, 1/2 half.
          </p>
          {rows.portions.map((row, n) => (
            <Field
              // biome-ignore lint/suspicious/noArrayIndexKey: a step's segments never reorder.
              key={n}
              label={
                row.written
                  ? `“${row.written}”, ${lineName(recipe, row.ref)}`
                  : lineName(recipe, row.ref)
              }
              name={`portion-${n}`}
              describedBy={portionsHint}
              decimal
              value={draft.portions[n] ?? ""}
              onChange={(value) =>
                setDraft((was) => ({ ...was, portions: was.portions.with(n, value) }))
              }
            />
          ))}
        </fieldset>
      )}
      {rows.timers.map((timer, n) => {
        const typed = draft.timers[n] ?? { low: "", high: "" };
        const setTimer = (patch: Partial<typeof typed>) =>
          setDraft((was) => ({ ...was, timers: was.timers.with(n, { ...typed, ...patch }) }));
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: a step's segments never reorder.
          <fieldset key={n} className="sheet-section">
            <legend>Timer “{timer.written}”</legend>
            <div className="edit-pair">
              <Field
                label="From, minutes"
                name={`timer-${n}`}
                decimal
                value={typed.low}
                onChange={(low) => setTimer({ low })}
              />
              <Field
                label="To, minutes"
                decimal
                value={typed.high}
                onChange={(high) => setTimer({ high })}
              />
            </div>
          </fieldset>
        );
      })}
    </EditForm>
  );
}

// A step's text, as Our Version edits or adds it: the step waits for enrich to segment it.
export function StepTextForm({
  text: start,
  onSave,
  ...props
}: Pick<FormProps, "disabled" | "note" | "onCancel"> & {
  text: string;
  submit?: string;
  onSave: (text: string) => Promise<string | null>;
}) {
  const [text, setText] = useState(start);
  const id = useId();
  return (
    <EditForm
      build={() => (text.trim() ? { edit: text.trim() } : { problem: "Write the step." })}
      onSave={onSave}
      {...props}
    >
      <div className="edit-field">
        <label htmlFor={id}>Step</label>
        <textarea
          id={id}
          className="text-input"
          rows={4}
          maxLength={2000}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      </div>
    </EditForm>
  );
}

function DifficultyForm({ recipe, ...props }: FormProps) {
  const [difficulty, setDifficulty] = useState<DifficultyChoice>(() => {
    const suggested = recipe.facts.difficulty;
    return suggested
      ? { prep: suggested.prep, cook: suggested.cook, cleanup: suggested.cleanup }
      : (recipe.difficulty ?? {});
  });
  return (
    <EditForm build={() => difficultyEdit(difficulty)} {...props}>
      <DifficultyField difficulty={difficulty} onChange={setDifficulty} required />
    </EditForm>
  );
}

// Each substitute saves or goes on its own, as the API edits one at a time; Cancel goes back.
function SubstitutionsForm({
  lineId,
  recipe,
  disabled,
  note,
  onSave,
  onCancel,
}: FormProps & { lineId: string }) {
  const { parse, substitutions } = recipe.facts.ingredients[lineId] ?? {};
  const items = substitutions?.items ?? [];
  // A substitute stands in for the line's amount in the line's unit, so its FDC portion fits that.
  const line = {
    unit: parse?.unit ?? null,
    unitKind: parse?.unit_kind ?? null,
    hasAmount: !!parse?.quantity,
  };
  const first = useRef<HTMLDivElement>(null);
  const noteId = useId();
  useEffect(() => {
    first.current?.querySelector<HTMLElement>("input")?.focus();
  }, []);
  useSheetFoot(first);
  return (
    <div className="review-form item-edit" ref={first}>
      {items.length > 1 && <p className="field-hint">Save each substitute on its own.</p>}
      {items.map((sub, index) => (
        <Substitute
          // biome-ignore lint/suspicious/noArrayIndexKey: the API names a substitute by its index.
          key={`${index}-${sub.wording}`}
          lineId={lineId}
          index={index}
          wording={sub.wording}
          ratio={sub.ratio}
          note={sub.note}
          food={{
            fdcId: sub.fdc_id,
            portionId: sub.portion_id,
            converts: sub.fdc.density_g_per_ml !== null || sub.fdc.grams_per_count !== null,
          }}
          line={line}
          disabled={disabled}
          noteId={note ? noteId : undefined}
          onSave={onSave}
        />
      ))}
      <div className="sheet-actions">
        {note && <Note id={noteId} note={note} />}
        <button type="button" className="button button-secondary" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}

function Substitute({
  lineId,
  index,
  wording,
  ratio,
  note,
  food: stored,
  line,
  disabled,
  noteId,
  onSave,
}: {
  lineId: string;
  index: number;
  wording: string;
  ratio: number;
  note: string;
  food: NonNullable<FoodPick>;
  line: Omit<SubstituteLine, "canonicalId">;
  disabled: boolean;
  noteId?: string;
  onSave: SaveEdit;
}) {
  const [typed, setTyped] = useState({ ratio: String(ratio), note });
  const [food, setFood] = useState(stored);
  const { problem, shown, saving, save } = useSave(onSave);
  return (
    <ProblemOf value={problem}>
      <form
        className="item-edit-substitute"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          save(substitutionEdit(lineId, index, typed.ratio, typed.note, food));
        }}
      >
        <fieldset className="sheet-section">
          <legend>{wording}</legend>
          <Field
            label="Ratio"
            hint="How much to use for each 1 of the line, such as 0.75."
            decimal
            value={typed.ratio}
            onChange={(value) => setTyped((was) => ({ ...was, ratio: value }))}
          />
          <Field
            label="Note"
            value={typed.note}
            onChange={(value) => setTyped((was) => ({ ...was, note: value }))}
          />
          <FoodPicker
            of="substitute"
            current={stored}
            food={food}
            startQuery={wording}
            defaultFrom={undefined}
            unit={line.unit}
            unitKind={line.unitKind}
            hasAmount={line.hasAmount}
            onPick={(picked) => picked && setFood(picked)}
          />
          {shown}
          <div className="site-actions">
            <button
              type="submit"
              className="button"
              disabled={disabled || saving}
              aria-describedby={noteId}
            >
              {saving ? "Saving…" : "Save"}
              <span className="visually-hidden"> {wording}</span>
            </button>
            <button
              type="button"
              className="text-button text-button-danger"
              disabled={disabled || saving}
              aria-describedby={noteId}
              onClick={() =>
                save({ edit: { kind: "remove_substitution", line_id: lineId, index } })
              }
            >
              Remove<span className="visually-hidden"> {wording}</span>
            </button>
          </div>
        </fieldset>
      </form>
    </ProblemOf>
  );
}

// Which Canonical Ingredient a pick names, so a new pick starts a substitute's food afresh.
const pickKeyOf = (pick: CanonicalPick) =>
  pick.kind === "keep" ? "" : pick.kind === "existing" ? pick.id : "new";

type OurSubstitutesProps = Pick<FormProps, "collection" | "disabled" | "note" | "onCancel"> & {
  start: SubstituteDraft[];
  line: SubstituteLine;
  submit?: string;
  onSave: (substitutes: SubstituteDraft[]) => Promise<string | null>;
};

// Our Version's substitutes for a line, saved together: each one's ratio, note, FDC food and
// portion, and an added one's Canonical Ingredient, existing or new, too. With every one removed,
// the line shows none.
export function OurSubstitutesForm({
  start,
  line,
  collection,
  onSave,
  ...props
}: OurSubstitutesProps) {
  const keys = useRef(0);
  const keyed = (entry: SubstituteEntry) => ({ ...entry, key: keys.current++ });
  const [entries, setEntries] = useState(() => start.map((from) => keyed(substituteEntry(from))));
  const host = useRef<HTMLDivElement>(null);
  // Add moves the focus into the substitute it adds; Remove to Add a substitute.
  const moved = useRef<"added" | "removed">(undefined);
  useEffect(() => {
    const focus = moved.current;
    moved.current = undefined;
    const subs = host.current?.querySelectorAll(".item-edit-substitute");
    if (focus === "added") subs?.[subs.length - 1]?.querySelector<HTMLElement>("input")?.focus();
    if (focus === "removed")
      host.current?.querySelector<HTMLElement>("[data-add-substitute]")?.focus();
  });
  return (
    <EditForm build={() => substituteDrafts(entries, line.canonicalId)} onSave={onSave} {...props}>
      <div ref={host}>
        <p className="field-hint">
          Your household’s substitutes for this line, in place of the recipe’s. With none, the line
          shows none.
        </p>
        {entries.map((entry, n) => (
          <OurSubstitute
            key={entry.key}
            n={n}
            entry={entry}
            line={line}
            collection={collection}
            onChange={(patch) =>
              setEntries((was) =>
                was.map((other) => (other.key === entry.key ? { ...other, ...patch } : other)),
              )
            }
            onRemove={() => {
              moved.current = "removed";
              setEntries((was) => was.filter((other) => other.key !== entry.key));
            }}
          />
        ))}
        {entries.length < MAX_SUBSTITUTES && (
          <button
            type="button"
            className="text-button"
            data-add-substitute
            onClick={() => {
              moved.current = "added";
              setEntries((was) => [...was, keyed(newSubstitute())]);
            }}
          >
            Add a substitute
          </button>
        )}
      </div>
    </EditForm>
  );
}

function OurSubstitute({
  n,
  entry,
  line,
  collection,
  onChange,
  onRemove,
}: {
  n: number;
  entry: SubstituteEntry;
  line: SubstituteLine;
  collection: Kitchen;
  onChange: (patch: Partial<SubstituteEntry>) => void;
  onRemove: () => void;
}) {
  const { from, pick } = entry;
  const picked =
    pick.kind === "existing"
      ? collection.canonical_ingredients.find((c) => c.id === pick.id)?.name
      : pick.kind === "new"
        ? pick.name
        : undefined;
  // An added one is named by the Canonical Ingredient picked, so two read apart, and its food
  // search starts from it, afresh on each pick.
  const name = from ? substituteName(from, collection) : picked || "New substitute";
  const searchFrom = from ? name : picked;
  return (
    <fieldset className="sheet-section item-edit-substitute">
      <legend>{name}</legend>
      {!from && (
        <CanonicalPicker
          currentId={undefined}
          of="substitute"
          searchName={`canonical-${n}`}
          collection={collection}
          pick={pick}
          reach={null}
          renamed={false}
          required
          onPick={(next) =>
            onChange({ pick: next, ...(pickKeyOf(next) !== pickKeyOf(pick) && { food: null }) })
          }
        />
      )}
      <Field
        label="Ratio"
        name={`ratio-${n}`}
        hint="How much to use for each 1 of the line, such as 0.75."
        decimal
        value={entry.ratio}
        onChange={(ratio) => onChange({ ratio })}
      />
      <Field label="Note" value={entry.note} onChange={(note) => onChange({ note })} />
      {searchFrom !== undefined && (
        <FoodPicker
          key={from ? "kept" : pickKeyOf(pick)}
          of="substitute"
          searchName={`food-${n}`}
          current={from ? substituteEntry(from).food : null}
          food={entry.food}
          startQuery={searchFrom}
          defaultFrom={!from && pick.kind === "existing" ? pick.id : undefined}
          unit={line.unit}
          unitKind={line.unitKind}
          hasAmount={line.hasAmount}
          onPick={(food) => food && onChange({ food })}
        />
      )}
      <button type="button" className="text-button text-button-danger" onClick={onRemove}>
        Remove<span className="visually-hidden"> {name}</span>
      </button>
    </fieldset>
  );
}
