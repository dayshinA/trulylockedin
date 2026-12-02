"use client";

import { useState } from "react";

import { FormNotice } from "@/components/forms/field-error";
import { movedMessage } from "@/app/(site)/book/booking-details";
import { MovePicker } from "@/app/(site)/book/move-picker";
import type { LocalDate } from "@/types/booking";

// "Change date or time" on the account page. The move action refreshes the
// page, so the list re-sorts with the new time.
export function MoveBookingButton({
  id,
  date,
  start,
}: {
  id: string;
  date: LocalDate;
  start: string;
}) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  return (
    <div className="flex flex-col gap-2">
      {open ? (
        <MovePicker
          access={{ bookingId: id }}
          current={{ date, start }}
          onClose={() => setOpen(false)}
          onMoved={(booking) => {
            setOpen(false);
            setMessage(movedMessage(booking));
          }}
        />
      ) : (
        <button
          type="button"
          onClick={() => {
            setMessage(null);
            setOpen(true);
          }}
          className="min-h-11 w-fit text-sm text-brand underline underline-offset-4 hover:text-brand-hover"
        >
          Change date or time
        </button>
      )}
      {message && <FormNotice tone="success">{message}</FormNotice>}
    </div>
  );
}
