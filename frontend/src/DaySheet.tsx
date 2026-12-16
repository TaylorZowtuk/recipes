import { useEffect, useId, useRef, useState } from "react";
import type { Card } from "./api/client";
import { BatchSizeForm } from "./BatchSize";
import { loadRecipe } from "./collection";
import { BackIcon, ForwardIcon } from "./icons";
import { LoadFailed } from "./LoadFailed";
import { PAUSED, useEditBlock } from "./RecipeFields";
import { Sheet } from "./Sheet";
import { Toast } from "./Toast";
import {
  addDays,
  DAY_NAMES,
  dayLabel,
  isPast,
  mondayOf,
  weekLabel,
  weekSubtitle,
} from "./weekDates";
import { dayOperations, dayRowName, onDay, placing } from "./weekPlan";
import { useToday, useWeek, useWeekEdit } from "./weeks";

export const OFFLINE = "You’re offline. Plan the week once you’re back online.";

// ‹ and › either side of the week's label, on the Week tab and in the day sheet.
export function WeekNav({
  monday,
  today,
  onMove,
}: {
  monday: string;
  today: string;
  onMove: (weeks: number) => void;
}) {
  const subtitle = weekSubtitle(monday, today);
  return (
    <div className="week-nav">
      <button
        type="button"
        className="icon-button"
        aria-label="Previous week"
        onClick={() => onMove(-1)}
      >
        <BackIcon />
      </button>
      <p className="week-label" aria-live="polite">
        <strong>{weekLabel(monday, today)}</strong>
        {subtitle && <span>{subtitle}</span>}
      </p>
      <button
        type="button"
        className="icon-button"
        aria-label="Next week"
        onClick={() => onMove(1)}
      >
        <ForwardIcon />
      </button>
    </div>
  );
}

type PlannedRecipe = Card;

// How a card's recipe goes on a day (see `placing`), from the recipe as this device has it. One
// that can't be loaded goes as the API starts it.
export const placingOf = (card: Card): Promise<ReturnType<typeof placing>> =>
  loadRecipe(card).then(placing, () => ({}));

// Which recipe the day sheet is open for, and the control to give focus back to when it closes.
export function useDaySheet() {
  const [recipe, setRecipe] = useState<PlannedRecipe | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  return {
    recipe,
    open(next: PlannedRecipe, button: HTMLElement) {
      opener.current = button;
      setRecipe(next);
    },
    close() {
      setRecipe(null);
      opener.current?.focus();
    },
  };
}

// The sheet that plans one recipe across days, opening at this week. Each tap writes at once and
// the sheet stays open, so several days can be chosen. A Ratio Recipe with a Batch Size and no
// default asks for one first, in the sheet, for each day it goes on.
export function DaySheet({
  recipe,
  onClose,
}: {
  recipe: PlannedRecipe | null;
  onClose: () => void;
}) {
  return (
    <Sheet
      open={!!recipe}
      title={
        recipe && (
          <>
            <span className="sheet-eyebrow">Add to a day</span>
            {recipe.title}
          </>
        )
      }
      onClose={onClose}
    >
      {recipe && <DayRows key={recipe.id} recipe={recipe} onDone={onClose} />}
    </Sheet>
  );
}

function DayRows({ recipe, onDone }: { recipe: PlannedRecipe; onDone: () => void }) {
  const today = useToday();
  const [offset, setOffset] = useState(0);
  const monday = addDays(mondayOf(today), offset * 7);
  const { plan, failed, writing, retry } = useWeek(monday);
  const { edit, busy, toast, dismiss } = useWeekEdit(monday);
  const blocked = useEditBlock();
  const status = useRef<HTMLParagraphElement>(null);
  const entriesId = useId();
  // How the recipe goes on a day, known before a tap so a tap writes at once; and the day a Batch
  // Size is being asked for, which shows in place of the days.
  const [how, setHow] = useState<Awaited<ReturnType<typeof placingOf>>>();
  const [asking, setAsking] = useState<number | null>(null);
  useEffect(() => {
    let current = true;
    void placingOf(recipe).then((found) => current && setHow(found));
    return () => {
      current = false;
    };
  }, [recipe]);

  const choose = (day: number) => {
    if (!plan) return;
    if (onDay(plan, day, recipe.id)) return void edit(dayOperations(plan, day, recipe.id));
    if (!how) return busy();
    if ("ask" in how) return setAsking(day);
    void edit(dayOperations(plan, day, recipe.id, how.amount));
  };

  if (plan && how && "ask" in how && asking !== null) {
    const label = dayLabel(monday, asking);
    return (
      <>
        <BatchSizeForm
          basis={how.ask}
          focus
          lead={`How much to make on ${label}?`}
          submit={`Add to ${label}`}
          onSubmit={(batch) => {
            setAsking(null);
            void edit(dayOperations(plan, asking, recipe.id, { kind: "batch", ...batch }));
          }}
          onCancel={() => setAsking(null)}
        />
        <Toast toast={toast} onDone={dismiss} />
      </>
    );
  }

  return (
    <>
      <WeekNav monday={monday} today={today} onMove={(weeks) => setOffset(offset + weeks)} />
      <p ref={status} role="status" tabIndex={-1} className="screen-note">
        {!plan && !failed && "Loading the week…"}
      </p>
      {!plan && failed && <LoadFailed what="The Week Plan" retry={retry} status={status} />}
      {blocked && <p className="screen-note">{blocked === "offline" ? OFFLINE : PAUSED}</p>}
      {plan && (
        <ul className="day-options">
          {DAY_NAMES.map((name, day) => {
            const on = onDay(plan, day, recipe.id);
            const past = isPast(addDays(monday, day), today);
            const titles = plan.days[day]?.map((entry) => entry.recipe_title).join(", ");
            return (
              <li key={name}>
                <button
                  type="button"
                  className={`day-option${on ? " day-option-on" : ""}${past ? " day-option-past" : ""}`}
                  disabled={!!blocked}
                  aria-disabled={writing || !how}
                  aria-label={dayRowName(recipe.title, dayLabel(monday, day), { on, past })}
                  aria-describedby={`${entriesId}-${day}`}
                  onClick={() => choose(day)}
                >
                  <span className="day-option-day">{dayLabel(monday, day)}</span>{" "}
                  <span id={`${entriesId}-${day}`} className="day-option-entries">
                    {titles || "Free"}
                  </span>{" "}
                  <span className="day-option-action">
                    {on ? "✓ Remove" : past ? "Log" : "Add"}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <div className="sheet-actions">
        <button type="button" className="button" onClick={onDone}>
          Done
        </button>
      </div>
      {/* In the sheet, as the open dialog covers anything shown on the page behind it. */}
      <Toast toast={toast} onDone={dismiss} />
    </>
  );
}

// "Add to a day" on the recipe page.
export function AddToDayButton({ recipe }: { recipe: PlannedRecipe }) {
  const sheet = useDaySheet();
  return (
    <>
      <button
        type="button"
        className="button"
        aria-haspopup="dialog"
        onClick={(event) => sheet.open(recipe, event.currentTarget)}
      >
        Add to a day
      </button>
      <DaySheet recipe={sheet.recipe} onClose={sheet.close} />
    </>
  );
}
