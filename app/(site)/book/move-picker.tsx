"use client";

import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useTransition,
} from "react";

import { FormAlert } from "@/components/site/form-field";
import type { BookingSummary } from "@/lib/booking/manage";
import type { MoveAccess } from "@/lib/booking/move";
import { groupSlots } from "@/lib/booking/slot-groups";
import { formatLocalDate } from "@/lib/format";
import type { LocalDate, Slot } from "@/types/booking";
import { DayGrid } from "./day-grid";
import { getMoveDays, getMoveSlots, moveMyBooking } from "./move-actions";

type Days = { first: LocalDate; last: LocalDate; openDays: LocalDate[] };

// Picks a new day and time for the client's own booking, then confirms the
// move. Used on the private link, Find my booking and the account page.
export function MovePicker({
  access,
  current,
  onMoved,
  onClose,
}: {
  access: MoveAccess;
  current: { date: LocalDate; start: string };
  onMoved: (booking: BookingSummary) => void;
  onClose: () => void;
}) {
  const [days, setDays] = useState<Days | null>(null);
  const [date, setDate] = useState<LocalDate | null>(null);
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [chosen, setChosen] = useState<Slot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [moving, startMove] = useTransition();
  // Only the latest day's times are shown when taps overtake each other.
  const latestDate = useRef<LocalDate | null>(null);
  const accessRef = useRef(access);

  function loadSlots(day: LocalDate) {
    latestDate.current = day;
    setSlots(null);
    void getMoveSlots(accessRef.current, day).then((result) => {
      if (latestDate.current !== day) return;
      if (result.ok) {
        setSlots(result.slots);
      } else {
        setSlots([]);
        setError(result.error);
      }
    });
  }

  const showDays = useEffectEvent(
    (result: Awaited<ReturnType<typeof getMoveDays>>) => {
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setDays(result);
      const firstOpen = result.openDays[0];
      if (firstOpen) {
        setDate(firstOpen);
        loadSlots(firstOpen);
      }
    },
  );

  useEffect(() => {
    let active = true;
    void getMoveDays(accessRef.current).then((result) => {
      if (active) showDays(result);
    });
    return () => {
      active = false;
    };
  }, []);

  function chooseDate(day: LocalDate) {
    setDate(day);
    setChosen(null);
    setError(null);
    loadSlots(day);
  }

  function confirm() {
    if (!chosen || !date) return;
    setError(null);
    startMove(async () => {
      // The schedule date and its time: a start after midnight belongs to
      // the evening before.
      const result = await moveMyBooking(accessRef.current, {
        date,
        start: chosen.start,
      });
      if (result.ok) {
        onMoved(result.booking);
        return;
      }
      setError(result.error);
      setChosen(null);
      if (result.reason === "slot_taken") loadSlots(date);
    });
  }

  const isCurrent = (slot: Slot) =>
    slot.date === current.date && slot.start === current.start;

  return (
    <section
      aria-labelledby="move-heading"
      className="mt-8 flex flex-col gap-6 border-t border-line pt-6"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h3 id="move-heading" className="font-display text-2xl font-semibold">
          Choose a new day and time
        </h3>
        <button
          type="button"
          onClick={onClose}
          className="min-h-11 px-2 text-sm text-muted hover:text-ink"
        >
          Keep my current time
        </button>
      </div>
      <p className="text-muted">
        The price stays as booked, and any deposit you&rsquo;ve paid carries
        over. Your current time is{" "}
        {formatLocalDate(current.date, "long")} at {current.start}.
      </p>

      {error && <FormAlert>{error}</FormAlert>}

      {!days ? (
        !error && <p className="text-muted">Finding free days…</p>
      ) : days.openDays.length === 0 ? (
        <p className="text-muted">
          There are no other free times right now. Please contact us and
          we&rsquo;ll try to fit you in.
        </p>
      ) : (
        <div className="grid gap-8 md:grid-cols-[minmax(0,20rem)_1fr] md:gap-10">
          <DayGrid
            first={days.first}
            last={days.last}
            selected={date}
            openDays={days.openDays}
            onSelect={chooseDate}
          />
          <div aria-live="polite" className="flex flex-col gap-6">
            {chosen && date ? (
              <div className="flex flex-col gap-4">
                <p className="text-lg">
                  Move your appointment to{" "}
                  <strong>
                    {formatLocalDate(chosen.date, "long")}, {chosen.start}–
                    {chosen.end}
                  </strong>
                  ?
                </p>
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={confirm}
                    disabled={moving}
                    className="min-h-12 rounded-full bg-brand px-8 font-semibold text-on-brand transition-colors hover:bg-brand-hover disabled:bg-line disabled:text-muted"
                  >
                    {moving ? "Moving…" : "Yes, move it"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setChosen(null)}
                    disabled={moving}
                    className="min-h-11 px-3 text-sm text-muted hover:text-ink"
                  >
                    Pick another time
                  </button>
                </div>
              </div>
            ) : !slots ? (
              <p className="text-muted">Finding times…</p>
            ) : slots.length === 0 ? (
              <p className="text-muted">
                No times available on {date && formatLocalDate(date, "long")}.
                Try another day.
              </p>
            ) : (
              groupSlots(slots, date).map(([label, group]) => (
                <div key={label}>
                  <h4 className="text-sm text-muted">{label}</h4>
                  <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4">
                    {group.map((slot) =>
                      isCurrent(slot) ? (
                        <span
                          key={slot.startUtc}
                          className="flex min-h-12 flex-col items-center justify-center rounded-sm border border-dashed border-field py-1 text-muted"
                        >
                          {slot.start}
                          <span className="text-[0.625rem] leading-tight font-semibold tracking-wide uppercase">
                            Current
                          </span>
                        </span>
                      ) : (
                        <button
                          key={slot.startUtc}
                          type="button"
                          onClick={() => {
                            setChosen(slot);
                            setError(null);
                          }}
                          className="flex min-h-12 items-center justify-center rounded-sm border border-field text-ink transition-colors hover:border-brand hover:bg-brand hover:text-on-brand"
                        >
                          {slot.start}
                        </button>
                      ),
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </section>
  );
}
