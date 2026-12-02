"use client";

import {
  Field,
  FormMessage,
  inputClass,
  SubmitButton,
  useAdminForm,
} from "../../_components/admin-form";
import { outlineButton } from "../../_components/admin-ui";
import { moveBookingAction } from "../actions";

// Date and start time for a confirmed booking. Opens folded, so the owner
// doesn't move a booking by accident.
export function MoveBookingForm({
  id,
  date,
  start,
  hasEmail,
}: {
  id: string;
  date: string;
  start: string;
  hasEmail: boolean;
}) {
  const { state, pending, onSubmit } = useAdminForm(moveBookingAction);
  const errors = state.fieldErrors ?? {};

  return (
    <details>
      <summary
        className={`${outlineButton} w-fit list-none [&::-webkit-details-marker]:hidden`}
      >
        Change date or time
      </summary>
      <form
        onSubmit={onSubmit}
        noValidate
        className="mt-5 flex flex-col gap-5 border-l-2 border-line pl-4"
      >
        <input type="hidden" name="id" value={id} />
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="New date" error={errors.date}>
            <input
              name="date"
              type="date"
              defaultValue={date}
              required
              className={inputClass}
            />
          </Field>
          <Field label="New start time" error={errors.start}>
            <input
              name="start"
              type="time"
              step={300}
              defaultValue={start}
              required
              className={inputClass}
            />
          </Field>
        </div>
        <p className="text-sm text-muted">
          Any time works as long as a chair is free, even outside your opening
          hours. After midnight, pick the next day&rsquo;s date. The length,
          price and deposit stay as booked.{" "}
          {hasEmail
            ? "The client is emailed the new time and their calendar is updated."
            : "This client has no email, so let them know yourself."}
        </p>
        <FormMessage state={state} />
        <SubmitButton pending={pending} pendingLabel="Moving…">
          Move booking
        </SubmitButton>
      </form>
    </details>
  );
}
