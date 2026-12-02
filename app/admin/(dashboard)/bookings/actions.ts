"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import { verifyAdmin } from "@/lib/auth/dal";
import { parseManualBookingForm } from "@/lib/booking/admin-forms";
import { refundDeposit } from "@/lib/booking/deposit";
import { moveMessage } from "@/lib/booking/move";
import {
  bookingStatusSchema,
  docIdSchema,
  localDateSchema,
  localTimeSchema,
} from "@/lib/booking/schemas";
import { notifyBooking } from "@/lib/email/booking-emails";
import { bookingRepository } from "@/lib/booking/server";
import {
  createBookingRef,
  createCancelToken,
  hashToken,
} from "@/lib/booking/tokens";
import {
  OWNER_REJECTION_MESSAGES,
  REJECTION_MESSAGES,
} from "@/lib/booking/validate";
import { formatLocalDate } from "@/lib/format";
import { invalid, type FormState } from "../_components/form-state";

const statusInput = z.object({
  id: docIdSchema,
  status: bookingStatusSchema.exclude(["awaiting_deposit", "confirmed"]),
});

// Invalid transitions are refused by the repository (rules.canTransition).
// The salon cancelling refunds a paid deposit (a client cancelling doesn't).
export async function setBookingStatusAction(formData: FormData) {
  await verifyAdmin();
  const parsed = statusInput.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return;

  const { id, status } = parsed.data;
  const repo = bookingRepository();
  const now = new Date();
  const result =
    status === "cancelled"
      ? await repo.cancelBooking(id, now)
      : await repo.updateBookingStatus(id, status, now);
  if (result.ok) {
    if (status === "cancelled") await refundDeposit(result.booking);
    // Emails read the booking afresh, so they include the refund.
    notifyBooking({ kind: "status_changed", id });
  } else {
    console.warn("Status change refused", id, status, result.reason);
  }
  refresh();
}

// After a refund failed (e.g. not enough Stripe balance yet).
export async function retryRefundAction(formData: FormData) {
  await verifyAdmin();
  const id = docIdSchema.safeParse(formData.get("id"));
  if (!id.success) return;
  const booking = await bookingRepository().getBooking(id.data);
  if (booking?.status === "cancelled") await refundDeposit(booking);
  refresh();
}

const notesInput = z.object({
  id: docIdSchema,
  adminNotes: z.string().trim().max(2000),
});

export async function saveAdminNotesAction(formData: FormData) {
  await verifyAdmin();
  const parsed = notesInput.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return;
  await bookingRepository().updateAdminNotes(
    parsed.data.id,
    parsed.data.adminNotes,
    new Date(),
  );
  refresh();
}

// Phone and walk-in bookings: any time, confirmed straight away, but never on
// top of another appointment (owner mode in validateBookingRequest).
export async function createManualBookingAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await verifyAdmin();
  const parsed = parseManualBookingForm(formData);
  if (!parsed.ok) return invalid(parsed.fieldErrors);
  const input = parsed.value;

  const repo = bookingRepository();
  const service = await repo.getService(input.serviceId);
  if (!service) return invalid({ serviceId: ["Choose a service"] });

  const now = new Date();
  const cancelToken = createCancelToken();
  const result = await repo.createBooking({
    service,
    optionIds: input.optionIds,
    date: input.date,
    start: input.start,
    client: {
      name: input.name,
      phone: input.phone,
      email: input.email,
      notes: input.notes,
    },
    ref: createBookingRef(),
    cancelTokenHash: hashToken(cancelToken),
    now,
    mode: "owner",
    premium: input.premium,
  });
  if (!result.ok) {
    return {
      status: "error",
      message:
        OWNER_REJECTION_MESSAGES[result.reason] ??
        REJECTION_MESSAGES[result.reason],
    };
  }

  const { booking } = result;
  // Emails the client (if they gave an email); the owner made it, so no
  // owner email.
  notifyBooking({ kind: "created", ref: booking.ref, cancelToken });
  if (input.adminNotes) {
    await repo.updateAdminNotes(booking.id, input.adminNotes, now);
  }
  return {
    status: "success",
    message: `Booked ${booking.client.name} for ${booking.start}–${booking.end}.`,
    bookingId: booking.id,
    managePath: `/book/${booking.ref}#t=${cancelToken}`,
  };
}

const moveInput = z.object({
  id: docIdSchema,
  date: localDateSchema,
  start: localTimeSchema.refine((t) => t !== "24:00", "Pick a start time"),
});

// The owner moving a confirmed booking: any time with a free chair (owner
// mode, like manual bookings). Price and deposit stay; the client is emailed.
export async function moveBookingAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await verifyAdmin();
  const parsed = moveInput.safeParse({
    id: formData.get("id"),
    date: formData.get("date"),
    start: formData.get("start"),
  });
  if (!parsed.success) {
    const errors = z.flattenError(parsed.error).fieldErrors;
    return invalid({
      ...(errors.date && { date: ["Pick a date"] }),
      ...(errors.start && { start: ["Pick a start time"] }),
    });
  }

  const result = await bookingRepository().moveBooking({
    ...parsed.data,
    mode: "owner",
    now: new Date(),
  });
  if (!result.ok) {
    return {
      status: "error",
      message:
        result.reason === "same_time"
          ? "That's already the booking's time."
          : (OWNER_REJECTION_MESSAGES[
              result.reason as keyof typeof OWNER_REJECTION_MESSAGES
            ] ?? moveMessage(result.reason)),
    };
  }

  const { booking } = result;
  notifyBooking({ kind: "moved", id: booking.id });
  refresh();
  return {
    status: "success",
    message: `Moved to ${formatLocalDate(booking.date, "long")}, ${booking.start}–${booking.end}.${booking.client.email ? " The client has been emailed." : ""}`,
  };
}
