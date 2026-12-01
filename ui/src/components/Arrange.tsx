// Dragging a tour's entries into the order they happened, latest on top, and to
// another day if that is where they belong. The starting order comes from
// crates/core/src/arrange.rs.
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type UniqueIdentifier,
} from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ArrowDownUp, GripVertical } from "lucide-react";
import { useState } from "react";
import { api } from "../api";
import { dayAt, dayOf, isDay, moveRow, planOf, rowsOf } from "../arrangePlan";
import { day, fullDay } from "../format";
import { categoryName, personName } from "../labels";
import { expenseTitle } from "../pages/ExpenseRow";
import { useApp } from "../state";
import type { Expense, Tour } from "../types";
import { Button, Money, Sheet } from "./ui";

/** A day's heading: entries move past it, it does not move by hand. */
function Day({ id }: { id: string }) {
  const { setNodeRef, transform, transition } = useSortable({ id, disabled: { draggable: true } });
  return (
    <li ref={setNodeRef} className="sortable-day" style={{ transform: CSS.Translate.toString(transform), transition }}>
      <h3>{fullDay(dayOf(id))}</h3>
    </li>
  );
}

function Row({ expense, payer, from, left }: { expense: Expense; payer: string; from: string; left: boolean }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: expense.id,
  });
  const title = expenseTitle(expense);
  const category = categoryName(expense.category);
  return (
    <li
      ref={setNodeRef}
      className={isDragging ? "dragging" : undefined}
      // Only up and down, and never stretched to the size of a neighbour.
      style={{ transform: CSS.Translate.toString(transform && { ...transform, x: 0 }), transition }}
    >
      <button type="button" className="drag-handle" ref={setActivatorNodeRef} {...attributes} {...listeners} aria-label={`Move ${title}`}>
        <GripVertical size={20} aria-hidden />
      </button>
      <span className="row-text">
        <span className="row-title">{title}</span>
        <span className="muted row-detail">
          {title !== category && `${category} · `}Paid by {payer}
          {from && ` · was ${day(from)}`}
          {left && " · not on the claim"}
        </span>
      </span>
      <span className="row-value">
        <Money paise={expense.home} />
      </span>
    </li>
  );
}

/** A company claim lists what I ask back and what the company paid, no more. */
const leftOut = (e: Expense) => e.paid_by !== "company" && !(e.paid_by === "me" && e.claim === "reimbursable" && !e.rejected);

function ArrangeSheet({ tour, onClose }: { tour: Tour; onClose: () => void }) {
  const { data, reload, notify, confirm } = useApp();
  const [error, setError] = useState("");
  const byId = new Map(data.expenses.map((e) => [e.id, e]));
  const [opened] = useState(() => tour.timeline.flatMap((id) => byId.get(id) ?? []));
  const [rows, setRows] = useState(() => rowsOf([...opened].reverse()));
  const [busy, setBusy] = useState(false);
  // The day each entry was on when the sheet opened.
  const was = new Map(opened.map((e) => [e.id, e.date]));
  // One removed on another device meanwhile is simply not shown.
  const shown = rows.filter((r) => isDay(r) || byId.has(r));
  const moved = new Set(planOf(shown, was).moves.map((m) => m.id));
  const sensors = useSensors(
    // A few pixels first, so a tap on the handle moves nothing.
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  // Read aloud by title and day, not by the entry's internal id.
  const named = (id: UniqueIdentifier) => {
    const entry = byId.get(String(id));
    return entry ? expenseTitle(entry) : "the entry";
  };
  const reordered = (active: UniqueIdentifier, over: UniqueIdentifier) =>
    moveRow(shown, shown.indexOf(String(active)), shown.indexOf(String(over)));
  const where = (active: UniqueIdentifier, over: UniqueIdentifier) => {
    const next = reordered(active, over);
    const at = next.indexOf(String(active));
    const date = dayAt(next, at);
    return `${fullDay(date)}, number ${at - next.indexOf(`day:${date}`)}`;
  };
  const end = ({ active, over }: DragEndEvent) => {
    if (over && active.id !== over.id) setRows(reordered(active.id, over.id));
  };

  const store = async (ids: string[], moves: { id: string; date: string }[], done: string) => {
    setBusy(true);
    try {
      // Rust saves nothing if this is no longer how the tour stands.
      const seen = opened.map((e) => ({ id: e.id, date: e.date }));
      await api({ op: "arrange_expenses", tour_id: tour.id, ids, moves, seen });
      await reload();
      notify(done);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  const save = async () => {
    const { ids, moves } = planOf(shown, was);
    // A new date changes the claim itself, so it is never saved unasked.
    if (moves.length) {
      const sure = await confirm(
        moves.length === 1 ? "Change the date of 1 entry?" : `Change the date of ${moves.length} entries?`,
        moves.map((m) => `${named(m.id)}, from ${day(was.get(m.id) ?? "")} to ${day(m.date)}`).join("; "),
        "Change and save",
      );
      if (!sure) return;
    }
    await store(ids, moves, moves.length ? "Order and dates saved" : "Order saved");
  };

  const reset = async () => {
    const sure = await confirm(
      "Forget your order?",
      "Entries on the same day go back to the order you added them. Dates stay as they are saved.",
      "Forget it",
    );
    if (sure) await store([], [], "Order reset");
  };

  return (
    <Sheet title="Arrange entries" onClose={onClose}>
      <p className="muted">
        Latest on top: drag by the handle so that what came later sits above. The report lists each category the other way,
        from the first entry to the last. Dragging under another day changes the entry's date, and you are asked first.
      </p>
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={end}
        accessibility={{
          screenReaderInstructions: { draggable: "Press space to pick up, the arrow keys to move, and space to drop." },
          announcements: {
            onDragStart: ({ active }) => `Picked up ${named(active.id)}.`,
            onDragOver: ({ active, over }) => (over ? `${named(active.id)} is at ${where(active.id, over.id)}.` : undefined),
            onDragEnd: ({ active, over }) => (over ? `${named(active.id)} dropped at ${where(active.id, over.id)}.` : undefined),
            onDragCancel: ({ active }) => `${named(active.id)} put back.`,
          },
        }}
      >
        <SortableContext items={shown} strategy={verticalListSortingStrategy}>
          <ol className="sortable">
            {shown.map((row) => {
              if (isDay(row)) return <Day key={row} id={row} />;
              const e = byId.get(row)!;
              return (
                <Row
                  key={row}
                  expense={e}
                  payer={e.paid_by === "me" ? "me" : personName(data, e.paid_by)}
                  from={moved.has(row) ? (was.get(row) ?? "") : ""}
                  left={tour.kind === "company" && leftOut(e)}
                />
              );
            })}
          </ol>
        </SortableContext>
      </DndContext>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="form-actions">
        {tour.order.length > 0 && (
          <Button variant="ghost" disabled={busy} onClick={reset}>
            Reset order
          </Button>
        )}
        <Button variant="primary" disabled={busy} onClick={save}>
          Save order
        </Button>
      </div>
    </Sheet>
  );
}

/** Offered once there are two entries to put in order. */
export function Arrange({ tour }: { tour: Tour }) {
  const [open, setOpen] = useState(false);
  // Once open it stays, even if a sync leaves nothing to put in order.
  if (!open && tour.timeline.length < 2) return null;
  return (
    <>
      <Button icon={ArrowDownUp} onClick={() => setOpen(true)}>
        Arrange
      </Button>
      {open && <ArrangeSheet tour={tour} onClose={() => setOpen(false)} />}
    </>
  );
}
