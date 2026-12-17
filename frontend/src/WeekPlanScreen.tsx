import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { BATCH_BASIS, type RatioBasis } from "./adjust";
import type { Card, EntryAmount, Factor, WeekPlanEntry } from "./api/client";
import { AskBatch, BatchSizeForm } from "./BatchSize";
import { useCollection } from "./collection";
import { OFFLINE, placingOf, WeekNav } from "./DaySheet";
import { DemoBanner } from "./DemoBanner";
import { SearchIcon } from "./icons";
import { LoadFailed } from "./LoadFailed";
import { Plate } from "./Plate";
import { PAUSED } from "./RecipeFields";
import { Screen } from "./Screen";
import { Sheet } from "./Sheet";
import { useIsEditor } from "./session";
import { recipePath } from "./slug";
import { Toast } from "./Toast";
import { byTitle, titleMatches } from "./titleSearch";
import { addDays, DAY_NAMES, dayLabel, isPast, mondayOf, weekLabel } from "./weekDates";
import { amountLabel, SCALES, scaleLabel } from "./weekPlan";
import { useToday, useWeekSource } from "./weeks";

// The Week tab. A visitor gets a Demo instead of the household's Week Plans, and no week is
// requested: Week Plans are the household's. The week shown outlives the swap, so a week moved to
// in the Demo while an editor's session loads stays when the household's Week Plan replaces it.
export function WeekPlanScreen() {
  const editor = useIsEditor();
  const [offset, setOffset] = useState<number>(useLocation().state?.weekOffset ?? 0);
  const week = { offset, onMove: (weeks: number) => setOffset(offset + weeks) };
  return (
    <Screen title="Week Plan">
      {editor ? (
        <WeekPlanner key="household" demo={false} {...week} />
      ) : (
        <>
          <DemoBanner>Sign in to plan the household’s week.</DemoBanner>
          <WeekPlanner key="demo" demo {...week} />
        </>
      )}
    </Screen>
  );
}

// One week, Monday to Sunday, with ‹ and › to the others. Past days stay editable, since the
// household corrects its record of what it cooked. Writes are never queued, so edits are off while
// offline or paused, except in a Demo, which lives on this device. Opening a week's Grocery List
// keeps that week in the history entry, so Back returns to it.
function WeekPlanner({
  demo,
  offset,
  onMove,
}: {
  demo: boolean;
  offset: number;
  onMove: (weeks: number) => void;
}) {
  const today = useToday();
  const navigate = useNavigate();
  const monday = addDays(mondayOf(today), offset * 7);
  const collection = useCollection();
  const { plan, failed, writing, retry, edit, busy, toast, dismiss, blocked } = useWeekSource(
    monday,
    demo,
  );
  const status = useRef<HTMLParagraphElement>(null);
  const [picking, setPicking] = useState<number | null>(null);
  const [scaling, setScaling] = useState<WeekPlanEntry | null>(null);
  // A recipe picked, while this device reads how it goes on the day: the week is busy meanwhile,
  // as while a write is under way. The pick is dropped when the week changes.
  const [reading, setReading] = useState(false);
  const pick = useRef<object | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: on each change of week.
  useEffect(
    () => () => {
      pick.current = null;
      setReading(false);
    },
    [monday],
  );
  // A Ratio Recipe picked for a day, waiting for its Batch Size.
  const [asking, setAsking] = useState<{ card: Card; day: number; basis: RatioBasis } | null>(null);
  const opener = useRef<HTMLElement | null>(null);

  // The Collection may still be loading, when only a known absence means the recipe is gone.
  const gone = (recipeId: string) =>
    collection.state === "ready" && !collection.value.cards.some((c) => c.id === recipeId);
  const closeSheets = () => {
    setPicking(null);
    setScaling(null);
    setAsking(null);
    opener.current?.focus();
  };
  // The picker's own close, which comes after a pick too, so it must leave alone the Batch Size
  // asked for once the recipe has loaded.
  const closePicker = () => {
    setPicking(null);
    opener.current?.focus();
  };
  const place = (day: number, card: Card, amount?: EntryAmount) =>
    void edit([{ op: "place", day, recipe_id: card.id, ...(amount && { amount }) }]);
  const scaled =
    scaling?.amount.kind === "scale" ? { entry: scaling, factor: scaling.amount.factor } : null;
  const batched =
    scaling?.amount.kind === "batch" ? { entry: scaling, batch: scaling.amount } : null;

  return (
    <div className="week-plan">
      <WeekNav monday={monday} today={today} onMove={onMove} />
      <p ref={status} role="status" tabIndex={-1} className="screen-note">
        {!plan && !failed && collection.state !== "failed" && "Loading the week…"}
      </p>
      {!plan && failed && <LoadFailed what="The Week Plan" retry={retry} status={status} />}
      {!plan && collection.state === "failed" && (
        <LoadFailed
          what="The Collection"
          offline={collection.offline}
          retry={collection.retry}
          status={status}
        />
      )}
      {blocked && <p className="screen-note">{blocked === "offline" ? OFFLINE : PAUSED}</p>}
      {plan && (
        <Link
          to={`/week/${monday}/grocery`}
          className="button button-secondary week-grocery"
          onClick={() => navigate(".", { replace: true, state: { weekOffset: offset } })}
        >
          Grocery List
        </Link>
      )}
      {plan &&
        DAY_NAMES.map((name, day) => (
          <Day
            key={name}
            monday={monday}
            day={day}
            today={today}
            entries={plan.days[day] ?? []}
            off={!!blocked}
            writing={writing || reading}
            gone={gone}
            onBusy={busy}
            onAdd={(button) => {
              opener.current = button;
              setPicking(day);
            }}
            onScale={(entry, button) => {
              opener.current = button;
              setScaling(entry);
            }}
            onRemove={(entry) => edit([{ op: "remove", entry_id: entry.entry_id }])}
          />
        ))}
      <Sheet
        open={picking !== null}
        title={
          picking !== null && (
            <>
              <span className="sheet-eyebrow">{weekLabel(monday, today)}</span>
              {`Pick a recipe for ${dayLabel(monday, picking)}`}
            </>
          )
        }
        onClose={closePicker}
      >
        {picking !== null && (
          <RecipePicker
            off={!!blocked}
            onPick={(card) => {
              const day = picking;
              setPicking(null);
              setReading(true);
              const picked = {};
              pick.current = picked;
              void placingOf(card).then((how) => {
                if (pick.current !== picked) return;
                setReading(false);
                if ("ask" in how) setAsking({ card, day, basis: how.ask });
                else place(day, card, how.amount);
              });
            }}
            onCancel={closePicker}
          />
        )}
      </Sheet>
      <Sheet
        open={!!asking}
        title={
          asking && (
            <>
              <span className="sheet-eyebrow">Batch Size</span>
              {asking.card.title}
            </>
          )
        }
        onClose={closeSheets}
      >
        {asking && (
          <AskBatch
            basis={asking.basis}
            day={dayLabel(monday, asking.day)}
            hideLegend
            onPlace={(amount) => {
              place(asking.day, asking.card, amount);
              closeSheets();
            }}
            onCancel={closeSheets}
          />
        )}
      </Sheet>
      <Sheet
        open={!!scaled}
        title={
          scaled && (
            <>
              <span className="sheet-eyebrow">Scale</span>
              {scaled.entry.recipe_title}
            </>
          )
        }
        onClose={closeSheets}
      >
        {scaled && (
          <ScaleChoices
            current={scaled.factor}
            onChoose={(factor) => {
              setScaling(null);
              if (factor === scaled.factor) return;
              void edit([
                {
                  op: "set_amount",
                  entry_id: scaled.entry.entry_id,
                  amount: { kind: "scale", factor },
                },
              ]);
            }}
            onCancel={closeSheets}
          />
        )}
      </Sheet>
      <Sheet
        open={!!batched}
        title={
          batched && (
            <>
              <span className="sheet-eyebrow">Batch Size</span>
              {batched.entry.recipe_title}
            </>
          )
        }
        onClose={closeSheets}
      >
        {batched && (
          <BatchSizeForm
            basis={BATCH_BASIS[batched.batch.unit]}
            batch={batched.batch}
            hideLegend
            submit="Save"
            onSubmit={(batch) => {
              closeSheets();
              if (batch.quantity === batched.batch.quantity && batch.unit === batched.batch.unit)
                return;
              void edit([
                {
                  op: "set_amount",
                  entry_id: batched.entry.entry_id,
                  amount: { kind: "batch", ...batch },
                },
              ]);
            }}
            onCancel={closeSheets}
          />
        )}
      </Sheet>
      <Toast toast={toast} onDone={dismiss} />
    </div>
  );
}

function Day({
  monday,
  day,
  today,
  entries,
  off,
  writing,
  gone,
  onBusy,
  onAdd,
  onScale,
  onRemove,
}: {
  monday: string;
  day: number;
  today: string;
  entries: WeekPlanEntry[];
  off: boolean;
  writing: boolean;
  gone: (recipeId: string) => boolean;
  onBusy: () => void;
  onAdd: (button: HTMLElement) => void;
  onScale: (entry: WeekPlanEntry, button: HTMLElement) => void;
  onRemove: (entry: WeekPlanEntry) => void;
}) {
  const id = useId();
  const add = useRef<HTMLButtonElement>(null);
  const date = addDays(monday, day);
  const isToday = date === today;
  const label = dayLabel(monday, day);
  const kind = isToday ? " week-day-today" : isPast(date, today) ? " week-day-past" : "";

  return (
    <section
      className={`week-day${kind}`}
      aria-labelledby={id}
      aria-current={isToday ? "date" : undefined}
    >
      <div className="week-day-head">
        <h2 id={id}>
          {label}
          {isToday && <span className="week-today"> Today</span>}
        </h2>
        {entries.length === 0 && <span className="week-free">Free</span>}
        <button
          ref={add}
          type="button"
          className="text-button week-add"
          aria-label={`+ Add to ${label}`}
          aria-haspopup="dialog"
          disabled={off}
          aria-disabled={writing}
          onClick={(event) => (writing ? onBusy() : onAdd(event.currentTarget))}
        >
          + Add
        </button>
      </div>
      {entries.length > 0 && (
        <ul className="week-entries">
          {entries.map((entry) => (
            <li key={entry.entry_id}>
              {gone(entry.recipe_id) ? (
                <span className="week-entry-title">{entry.recipe_title}</span>
              ) : (
                // The recipe opens at the entry's scale or Batch Size, which its Adjust sheet then
                // shows.
                <Link
                  className="week-entry-title"
                  to={recipePath(
                    { id: entry.recipe_id, title: entry.recipe_title },
                    entry.amount.kind === "batch" ? entry.amount : entry.amount.factor,
                  )}
                >
                  {entry.recipe_title}
                </Link>
              )}
              <button
                type="button"
                className="chip week-scale"
                aria-label={`${entry.amount.kind === "batch" ? "Batch Size of" : "Scale"} ${entry.recipe_title}, now ${amountLabel(entry.amount)}`}
                aria-haspopup="dialog"
                disabled={off}
                aria-disabled={writing}
                onClick={(event) => (writing ? onBusy() : onScale(entry, event.currentTarget))}
              >
                {amountLabel(entry.amount)}
              </button>
              <button
                type="button"
                className="icon-button week-remove"
                aria-label={`Remove ${entry.recipe_title} from ${label}`}
                disabled={off}
                aria-disabled={writing}
                onClick={() => {
                  if (writing) return onBusy();
                  // The button goes with its entry, so focus moves on first.
                  add.current?.focus();
                  onRemove(entry);
                }}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function RecipePicker({
  off,
  onPick,
  onCancel,
}: {
  off: boolean;
  onPick: (card: Card) => void;
  onCancel: () => void;
}) {
  const collection = useCollection();
  const [query, setQuery] = useState("");
  const status = useRef<HTMLParagraphElement>(null);
  const cards = useMemo(
    () => (collection.state === "ready" ? [...collection.value.cards].sort(byTitle) : []),
    [collection],
  );
  const shown = cards.filter((card) => titleMatches(card.title, query));

  return (
    <>
      <search className="search picker-search">
        <SearchIcon />
        <input
          type="search"
          aria-label="Search recipe titles"
          placeholder="Search recipes"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </search>
      <p ref={status} role="status" tabIndex={-1} className="screen-note">
        {collection.state === "loading" && "Loading the Collection…"}
        {collection.state === "ready" && shown.length === 0 && "No recipes match."}
      </p>
      {collection.state === "failed" && (
        <LoadFailed what="The Collection" retry={collection.retry} status={status} />
      )}
      <ul className="picker-list">
        {shown.map((card) => (
          <li key={card.id}>
            <button
              type="button"
              className="picker-row"
              disabled={off}
              onClick={() => onPick(card)}
            >
              <Plate title={card.title} size="card" preview={card.preview} />
              <span>{card.title}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="sheet-actions">
        <button type="button" className="button button-secondary" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </>
  );
}

function ScaleChoices({
  current,
  onChoose,
  onCancel,
}: {
  current: Factor;
  onChoose: (factor: Factor) => void;
  onCancel: () => void;
}) {
  return (
    <>
      <ul className="chips chips-wrap sheet-section">
        {SCALES.map((factor) => (
          <li key={factor}>
            <button
              type="button"
              className="chip"
              aria-pressed={factor === current}
              onClick={() => onChoose(factor)}
            >
              {scaleLabel(factor)}
            </button>
          </li>
        ))}
      </ul>
      <div className="sheet-actions">
        <button type="button" className="button button-secondary" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </>
  );
}
