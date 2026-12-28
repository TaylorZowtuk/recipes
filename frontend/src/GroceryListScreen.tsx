import {
  type FormEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { Link, Navigate, useParams } from "react-router";
import {
  api,
  type CanonicalIngredient,
  type Card,
  type GroceryExtra,
  type IngredientOperation,
  type KitchenSettings,
} from "./api/client";
import { useCollection, useRecipes } from "./collection";
import { DemoBanner } from "./DemoBanner";
import { SAVED_NOT_REFRESHED } from "./editRecipe";
import {
  type GroceryItem,
  groceryList,
  MAX_EXTRA_TEXT,
  matchExtra,
  newExtraId,
  type Staple,
  stapleExtraId,
} from "./grocery";
import { type ExtrasChange, extrasUndo, ingredientUndo } from "./groceryActions";
import { CheckIcon, ChevronIcon, MoreIcon } from "./icons";
import { stapleNotice } from "./kitchenSettings";
import { LoadFailed } from "./LoadFailed";
import { PAUSED, useMounted } from "./RecipeFields";
import { Screen } from "./Screen";
import { Sheet } from "./Sheet";
import { useIsEditor } from "./session";
import { recipePath } from "./slug";
import { Toast } from "./Toast";
import { useUnsavedInput } from "./unsavedInput";
import { dayLabel, mondayOf, weekLabel, weekSubtitle } from "./weekDates";
import { scaleLabel, type WeekWrite } from "./weekPlan";
import { useToday, useWeekSource } from "./weeks";

type StoreCategory = KitchenSettings["store_categories"][number];

const UNDONE = "Undone.";
const OFFLINE =
  "You’re offline. Ticks and added items sync later; the rest waits until you’re back.";
const PAUSED_LIST =
  "Editing is paused. Ticks and added items sync later; the rest waits until it’s back.";
const UNDO_OFFLINE = "You’re offline. Undo once you’re back online.";

// One week's Grocery List, opened from its Week Plan. Week Plans are the household's, so a visitor
// gets the Demo Week Plan's list instead.
export function GroceryListScreen() {
  const { monday = "" } = useParams();
  const editor = useIsEditor();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(monday) || mondayOf(monday) !== monday)
    return <Navigate to="/week" replace />;
  return (
    <Screen title="Grocery List" pushed>
      {editor ? (
        <GroceryListBody key="household" monday={monday} demo={false} />
      ) : (
        <>
          <DemoBanner>Sign in to see the household’s Grocery List.</DemoBanner>
          <GroceryListBody key="demo" monday={monday} demo />
        </>
      )}
    </Screen>
  );
}

// The list is computed here from the Week Plan, its Ready recipes and the Kitchen settings. Ticks
// and Extras are queued, so they stay on while offline or paused and show at once, the list
// re-sorting around them. An item's actions change its Canonical Ingredient for every week, which
// is off while offline or paused, or its Extras for this one, one write at a time, each with an
// Undo. A Demo's list changes only the Demo, on this device, so it stays on while offline or paused.
function GroceryListBody({ monday, demo }: { monday: string; demo: boolean }) {
  const today = useToday();
  const collection = useCollection();
  const {
    plan,
    failed,
    retry,
    tick,
    putExtra,
    removeExtra,
    toast,
    notify,
    dismiss,
    ingredients = [],
    changeIngredient: change,
    blocked,
  } = useWeekSource(monday, demo);
  const mounted = useMounted();
  const status = useRef<HTMLParagraphElement>(null);
  const [announcement, setAnnouncement] = useState("");
  const [acting, setActing] = useState<GroceryItem | null>(null);
  const [working, setWorking] = useState(false);
  const busy = useRef(false);
  const undo = useRef<() => void>(() => {});
  // Whether the Undo on show changes a Canonical Ingredient, so it's off while offline or paused.
  const [undoVersioned, setUndoVersioned] = useState(false);
  // The item whose actions last opened, to take focus back once they close, and again when its
  // action re-renders it (moved to another category) or takes it off the list, leaving the add field.
  // It's kept while focus is on the item or lost, so a disabled add field gets it once it's enabled.
  const returnTo = useRef<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const focusReturn = () =>
    (
      (returnTo.current && document.getElementById(actionsId(returnTo.current))) ||
      field.current
    )?.focus();
  useEffect(() => {
    const key = returnTo.current;
    if (!key || acting) return;
    if (document.activeElement === document.body) focusReturn();
    const at = document.activeElement;
    if (at !== document.body && at?.id !== actionsId(key)) returnTo.current = null;
  });

  const loaded = collection.state === "ready" ? collection.value : undefined;
  const planned = new Set(plan?.days.flat().map((entry) => entry.recipe_id));
  const cards = loaded?.cards ?? [];
  const ready: Card[] = cards.filter((c) => c.status === "ready" && planned.has(c.id));
  const recipes = useRecipes(ready);
  const list =
    plan && loaded && recipes.state === "ready"
      ? groceryList(
          plan,
          new Map(recipes.value.map((recipe) => [recipe.id, recipe])),
          ingredients,
          loaded.kitchen_settings,
        )
      : undefined;
  const subtitle = weekSubtitle(monday, today);
  const extras = plan?.grocery_extras ?? {};
  const categories = loaded?.kitchen_settings.store_categories ?? [];
  const ingredientOf = (item: GroceryItem) =>
    item.canonical_id ? ingredients.find(({ id }) => id === item.canonical_id) : undefined;

  const toggle = async (item: GroceryItem, categoryName: string) => {
    const on = !item.ticked;
    const outcome = await tick({ op: on ? "tick" : "untick", tick: item.tick });
    if (outcome.kind === "saved")
      setAnnouncement(
        on
          ? `Bought ${item.name}, moved to the end of ${categoryName}`
          : `${item.name} back on the list`,
      );
  };

  // One Extra or Canonical Ingredient write at a time, so an Undo can't race what it undoes and an
  // ingredient's second write can't go at the version its first replaced.
  async function run<T>(work: () => Promise<T>): Promise<T | undefined> {
    if (busy.current) return undefined;
    busy.current = true;
    setWorking(true);
    try {
      return await work();
    } finally {
      busy.current = false;
      if (mounted.current) setWorking(false);
    }
  }

  // Shows `text` with an Undo that runs `back`, which says what became of it, or nothing when a
  // notice of its own already shows. `versioned`: it changes a Canonical Ingredient.
  const offer = (text: string, back: () => Promise<string | undefined>, versioned: boolean) => {
    setUndoVersioned(versioned);
    undo.current = () =>
      void run(async () => {
        notify(null);
        const said = await back();
        if (said && mounted.current) notify({ text: said, brief: said === UNDONE });
      });
    notify({ text, undo: "undo" });
  };

  const changeExtras = async ({ put, remove }: ExtrasChange): Promise<WeekWrite> => {
    for (const [id, extra] of Object.entries(put)) {
      const outcome = await putExtra(id, extra);
      if (outcome.kind !== "saved") return outcome;
    }
    for (const id of remove) {
      const outcome = await removeExtra(id);
      if (outcome.kind !== "saved") return outcome;
    }
    return { kind: "saved" };
  };

  const extrasAction = (change: ExtrasChange, done: string) =>
    run(async () => {
      const before = extras;
      if ((await changeExtras(change)).kind !== "saved" || !mounted.current) return;
      offer(
        done,
        async () =>
          (await changeExtras(extrasUndo(change, before))).kind === "saved" ? UNDONE : undefined,
        false,
      );
    });

  const ingredientAction = (
    ingredient: CanonicalIngredient,
    operation: IngredientOperation,
    done: string,
  ) =>
    run(async () => {
      notify(null);
      const { id, version } = ingredient;
      const { outcome, refreshed, after } = await change(id, version, operation);
      if (!mounted.current) return;
      if (!after) {
        const text = stapleNotice(outcome, refreshed);
        return void (text && notify({ text }));
      }
      offer(
        refreshed ? done : SAVED_NOT_REFRESHED,
        async () => {
          const back = ingredientUndo(operation, ingredient);
          const undone = await change(id, after.version, back);
          if (undone.after) return undone.refreshed ? UNDONE : SAVED_NOT_REFRESHED;
          return stapleNotice(undone.outcome, undone.refreshed) ?? undefined;
        },
        true,
      );
    });

  const addExtra = async (extra: GroceryExtra, id = newExtraId()) => {
    const outcome = await run(() => putExtra(id, extra));
    const saved = outcome?.kind === "saved";
    if (saved) setAnnouncement(`Added ${extra.text}`);
    return saved;
  };

  const categoryName = (id: string) => categories.find((c) => c.id === id)?.name ?? "Other";
  const ingredient = acting && ingredientOf(acting);
  const textExtra = acting && !acting.canonical_id ? acting.extras?.[0] : undefined;
  const closeActions = () => {
    setActing(null);
    focusReturn();
  };

  return (
    <div className="grocery-list">
      <p className="week-label grocery-week">
        <strong>{weekLabel(monday, today)}</strong>
        {subtitle && <span>{subtitle}</span>}
      </p>
      <p ref={status} role="status" tabIndex={-1} className="screen-note">
        {!list && !failed && collection.state !== "failed" && recipes.state !== "failed"
          ? "Loading the Grocery List…"
          : list &&
            plan?.days.every((day) => day.length === 0) &&
            Object.keys(extras).length === 0 &&
            "Nothing planned this week."}
      </p>
      <p role="status" className="visually-hidden">
        {announcement}
      </p>
      {!plan && failed && <LoadFailed what="The Week Plan" retry={retry} status={status} />}
      {collection.state === "failed" && (
        <LoadFailed
          what="The Collection"
          offline={collection.offline}
          retry={collection.retry}
          status={status}
        />
      )}
      {plan && recipes.state === "failed" && (
        <LoadFailed
          what="The planned recipes"
          offline={recipes.offline}
          retry={recipes.retry}
          status={status}
        />
      )}
      {list && blocked && (
        <p className="screen-note">{blocked === "offline" ? OFFLINE : PAUSED_LIST}</p>
      )}
      {list && loaded && (planned.size > 0 || Object.keys(extras).length > 0) && (
        <AddExtra
          categories={categories}
          match={(text) => matchExtra(text, loaded.wordings, ingredients)}
          suggest={!demo && !blocked}
          working={working}
          field={field}
          onFocus={() => {
            returnTo.current = null;
          }}
          onAdd={addExtra}
        />
      )}
      {list && list.notReady.length > 0 && (
        <div className="grocery-not-ready">
          <p>Not on the list until they’re Ready:</p>
          <ul>
            {list.notReady.map(({ recipe_id, title }) => (
              <li key={recipe_id}>
                {cards.some((card) => card.id === recipe_id) ? (
                  <Link to={recipePath({ id: recipe_id, title })}>{title}</Link>
                ) : (
                  title
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {list?.categories.map(({ category, items }) => (
        <Category key={category.id ?? "other"} name={category.name}>
          {items.map((item) => (
            <Item
              key={item.key}
              monday={monday}
              item={item}
              ticked={item.ticked}
              actionsOff={!!blocked && !item.extras}
              onTick={() => void toggle(item, category.name)}
              onActions={
                item.extras || ingredientOf(item)
                  ? () => {
                      returnTo.current = item.key;
                      setActing(item);
                    }
                  : undefined
              }
            />
          ))}
        </Category>
      ))}
      {list && (
        <Staples
          staples={list.staples}
          off={working}
          onAdd={({ name, canonical_id, store_category_id }) =>
            void addExtra(
              { text: name, canonical_id, store_category_id },
              stapleExtraId(canonical_id),
            )
          }
        />
      )}
      <Sheet open={!!acting} title={acting?.name ?? ""} onClose={closeActions}>
        {acting && (
          <ItemActions
            staple={!!ingredient && !ingredient.pantry_staple}
            categories={ingredient || textExtra ? categories : undefined}
            current={
              ingredient?.store_category_id ?? (textExtra && extras[textExtra]?.store_category_id)
            }
            removable={!!acting.extras}
            stapleOff={!!blocked || working}
            moveOff={(!!ingredient && !!blocked) || working}
            removeOff={working}
            onStaple={() => {
              setActing(null);
              if (ingredient)
                void ingredientAction(
                  ingredient,
                  { op: "set_pantry_staple", pantry_staple: true },
                  acting.extras
                    ? `${ingredient.name} is a Pantry Staple now. What you added stays on this week’s list.`
                    : `${ingredient.name} is a Pantry Staple now, so it’s off the list.`,
                );
            }}
            onMove={(to) => {
              setActing(null);
              const done = `Moved ${acting.name} to ${categoryName(to)}.`;
              const extra = textExtra && extras[textExtra];
              if (ingredient)
                void ingredientAction(
                  ingredient,
                  { op: "set_store_category", store_category_id: to },
                  done,
                );
              else if (textExtra && extra)
                void extrasAction(
                  { put: { [textExtra]: { ...extra, store_category_id: to } }, remove: [] },
                  done,
                );
            }}
            onRemove={() => {
              setActing(null);
              void extrasAction(
                { put: {}, remove: acting.extras ?? [] },
                `Removed the added ${acting.name}.`,
              );
            }}
          />
        )}
      </Sheet>
      <Toast
        toast={toast}
        disabled={working || (undoVersioned && !!blocked)}
        why={undoVersioned && blocked ? (blocked === "offline" ? UNDO_OFFLINE : PAUSED) : undefined}
        onUndo={() => undo.current()}
        onDone={dismiss}
      />
    </div>
  );
}

const actionsId = (key: string) => `grocery-actions-${key}`;

// How long typing pauses before unmatched text asks the API which Store Category it goes under.
export const SUGGEST_PAUSE_MS = 450;

// Puts something on this week's list by hand. Text the Wording Cache knows joins its Canonical
// Ingredient's item; anything else asks which Store Category it goes under first, with the one
// the API suggests once typing pauses already chosen, and said to a screen reader, when `suggest`
// holds; otherwise, as in a Demo, offline or paused, it only asks on Add, though a suggestion
// already on screen stays. A category the editor picks wins over it, and changing the text drops
// both. While a write runs only Add and the category are off, so the field keeps focus and a
// phone's keyboard stays up. Extras are queued, so it stays on while offline or paused.
export function AddExtra({
  categories,
  match,
  suggest,
  working,
  field,
  onFocus,
  onAdd,
}: {
  categories: StoreCategory[];
  match: (text: string) => CanonicalIngredient | null;
  suggest: boolean;
  working: boolean;
  field: RefObject<HTMLInputElement | null>;
  onFocus: () => void;
  onAdd: (extra: GroceryExtra) => Promise<boolean>;
}) {
  const id = useId();
  const [text, setText] = useState("");
  const [asking, setAsking] = useState(false);
  useUnsavedInput(text !== "");
  const [picked, setPicked] = useState("");
  const trimmed = text.trim();
  const unknown = !!trimmed && !match(trimmed);
  const suggestedId = useSuggestedCategory(trimmed, suggest && unknown);
  const suggested = picked || !unknown ? undefined : categories.find((c) => c.id === suggestedId);
  const category = picked || suggested?.id || "";
  const select = useRef<HTMLSelectElement>(null);
  useEffect(() => {
    if (asking) select.current?.focus();
  }, [asking]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!trimmed) return;
    const found = match(trimmed);
    if (!found && !category) {
      setAsking(true);
      select.current?.focus();
      return;
    }
    const extra = found
      ? { text: trimmed, canonical_id: found.id, store_category_id: found.store_category_id }
      : { text: trimmed, canonical_id: null, store_category_id: category };
    if (!(await onAdd(extra))) return;
    // Anything typed while it saved stays.
    setText((now) => (now === text ? "" : now));
    setAsking(false);
    setPicked("");
  };

  return (
    <form className="ingest-form grocery-add" noValidate onSubmit={submit}>
      <fieldset>
        <label htmlFor={`${id}-text`} className="visually-hidden">
          Add to the list
        </label>
        <div className="ingest-row">
          <input
            ref={field}
            id={`${id}-text`}
            className="text-input"
            autoComplete="off"
            maxLength={MAX_EXTRA_TEXT}
            placeholder="Add to the list"
            value={text}
            onFocus={onFocus}
            onChange={(event) => {
              setText(event.target.value);
              setAsking(false);
              setPicked("");
            }}
          />
          <button type="submit" className="button" disabled={working}>
            Add
          </button>
        </div>
        {(asking || category) && (
          <div className="grocery-add-category">
            <label htmlFor={`${id}-category`}>Store Category for “{trimmed}”</label>
            <select
              ref={select}
              id={`${id}-category`}
              className="text-input"
              disabled={working}
              value={category}
              onChange={(event) => setPicked(event.target.value)}
            >
              <option value="" disabled>
                Choose one
              </option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </fieldset>
      <p role="status" className="visually-hidden">
        {suggested && `Suggested Store Category for “${trimmed}”: ${suggested.name}`}
      </p>
    </form>
  );
}

// The Store Category id the API suggests for `text`, asked once typing pauses while `ask` holds,
// or null until it answers, when it has none or when the call fails. `ask` gates only the call:
// an answer for `text` stays once it turns false. The last answer, when it is a suggestion for
// `text`, is kept without asking again (say, when `ask` turns true again); no suggestion or a
// failed call is asked again. After an answer for other text, coming back to `text` asks again,
// and that answer replaces the last even when it fails.
function useSuggestedCategory(text: string, ask: boolean) {
  const [suggested, setSuggested] = useState<{ text: string; id: string | null }>();
  const last = useRef(suggested);
  useEffect(() => {
    if (!ask || (last.current?.text === text && last.current.id !== null)) return;
    const controller = new AbortController();
    const answered = (id: string | null) => {
      if (controller.signal.aborted) return;
      last.current = { text, id };
      setSuggested(last.current);
    };
    const timer = setTimeout(async () => {
      try {
        const { data } = await api.POST("/api/extras/store-category", {
          body: { text },
          signal: controller.signal,
        });
        answered(data?.store_category_id ?? null);
      } catch {
        answered(null);
      }
    }, SUGGEST_PAUSE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [text, ask]);
  return suggested?.text === text ? suggested.id : null;
}

// The Pantry Staples the week's recipes use, left off the list, each a tap from coming back on it.
function Staples({
  staples,
  off,
  onAdd,
}: {
  staples: Staple[];
  off: boolean;
  onAdd: (staple: Staple) => void;
}) {
  if (staples.length === 0) return null;
  return (
    <details className="grocery-staples">
      <summary>Pantry staples ({staples.length})</summary>
      <ul>
        {staples.map((staple) => (
          <li key={staple.canonical_id}>
            <span>{staple.name}</span>
            <button
              type="button"
              className="button button-secondary"
              aria-label={`Add ${staple.name}`}
              disabled={off}
              onClick={() => onAdd(staple)}
            >
              Add
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}

// An item's action sheet: what applies to it of making its Canonical Ingredient a Pantry Staple,
// moving it (or a text-only Extra) to another Store Category, and removing its Extras. Each says
// whether it's off: the Canonical Ingredient's changes are while offline or paused, the Extras'
// aren't.
function ItemActions({
  staple,
  categories,
  current,
  removable,
  stapleOff,
  moveOff,
  removeOff,
  onStaple,
  onMove,
  onRemove,
}: {
  staple: boolean;
  categories?: StoreCategory[];
  current?: string;
  removable: boolean;
  stapleOff: boolean;
  moveOff: boolean;
  removeOff: boolean;
  onStaple: () => void;
  onMove: (to: string) => void;
  onRemove: () => void;
}) {
  const group = useId();
  const [moving, setMoving] = useState(false);
  const [target, setTarget] = useState(current);
  const choices = useRef<HTMLFieldSetElement>(null);
  // The button that opened this view is gone, so focus goes to the checked choice.
  useEffect(() => {
    if (!moving) return;
    const inputs = choices.current;
    (
      inputs?.querySelector<HTMLInputElement>("input:checked") ?? inputs?.querySelector("input")
    )?.focus();
  }, [moving]);
  if (moving && categories)
    return (
      <>
        <fieldset ref={choices} className="sheet-section">
          <legend>Move to</legend>
          <div className="choices">
            {categories.map((category) => (
              <label key={category.id} className="choice">
                <input
                  type="radio"
                  className="visually-hidden"
                  name={group}
                  checked={target === category.id}
                  onChange={() => setTarget(category.id)}
                />
                <span className="choice-text">{category.name}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="sheet-actions">
          <button
            type="button"
            className="button"
            disabled={moveOff || !target || target === current}
            onClick={() => target && onMove(target)}
          >
            Move
          </button>
        </div>
      </>
    );
  return (
    <div className="sheet-actions grocery-actions">
      {staple && (
        <button
          type="button"
          className="button button-secondary"
          disabled={stapleOff}
          onClick={onStaple}
        >
          Always have this (pantry staple)
        </button>
      )}
      {categories && (
        <button
          type="button"
          className="button button-secondary"
          disabled={moveOff}
          onClick={() => setMoving(true)}
        >
          Move to category…
        </button>
      )}
      {removable && (
        <button
          type="button"
          className="button button-secondary"
          disabled={removeOff}
          onClick={onRemove}
        >
          Remove added
        </button>
      )}
    </div>
  );
}

function Category({ name, children }: { name: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className="grocery-category" aria-labelledby={id}>
      <h2 id={id}>{name}</h2>
      <ul>{children}</ul>
    </section>
  );
}

// A Grocery Item: its tick, a tap anywhere else opens each recipe's own amount and day, and its
// actions, when it has any. Its `added` marks what Extras put on it.
function Item({
  monday,
  item,
  ticked,
  actionsOff,
  onTick,
  onActions,
}: {
  monday: string;
  item: GroceryItem;
  ticked: boolean;
  actionsOff: boolean;
  onTick: () => void;
  onActions?: () => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const expands = item.breakdown.length > 0;
  const content = (
    <>
      <span className="grocery-item-name">
        {item.name}
        {item.recipe && " "}
        {item.recipe && (
          <span className="grocery-item-note">
            {item.recipe}
            {item.factor && ` · ${scaleLabel(item.factor)}`}
            {item.batch && ` · ${item.batch} batch`}
          </span>
        )}
        {item.added && " "}
        {item.added && <span className="grocery-item-note">{item.added}</span>}
        {!ticked && item.tickedEarlier && " "}
        {!ticked && item.tickedEarlier && (
          <span className="grocery-item-note">{item.tickedEarlier} ticked earlier</span>
        )}
      </span>
      {item.amount && (
        <>
          {" "}
          <span className="grocery-item-amount">{item.amount}</span>
        </>
      )}
    </>
  );
  return (
    <li className={ticked ? "grocery-item grocery-item-ticked" : "grocery-item"}>
      <button
        type="button"
        className="step-tick grocery-tick"
        aria-pressed={ticked}
        aria-label={`Bought ${item.name}`}
        onClick={onTick}
      >
        <CheckIcon />
      </button>
      {expands ? (
        <button
          type="button"
          className="grocery-item-main"
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          onClick={() => setOpen(!open)}
        >
          {content}
          <span className="grocery-chevron">
            <ChevronIcon />
          </span>
        </button>
      ) : (
        <div className="grocery-item-main">{content}</div>
      )}
      {onActions ? (
        <button
          type="button"
          id={actionsId(item.key)}
          className="grocery-more"
          aria-label={`Actions for ${item.name}`}
          disabled={actionsOff}
          onClick={onActions}
        >
          <MoreIcon />
        </button>
      ) : (
        <span />
      )}
      {open && expands && (
        <ul id={id} className="grocery-breakdown">
          {item.breakdown.map((row) => (
            <li key={row.entry_id}>
              <span>
                {row.title} <span className="grocery-item-note">{dayLabel(monday, row.day)}</span>
              </span>{" "}
              <span>{row.amount}</span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
