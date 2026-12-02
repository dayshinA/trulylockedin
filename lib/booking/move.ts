import { z } from "zod";

import type { Booking, LocalDate, Slot } from "@/types/booking";
import {
  bookingSummary,
  findOwnBooking,
  type BookingSummary,
  type ManageCredentials,
} from "./manage";
import {
  BookingNotConfiguredError,
  loadAvailableSlots,
  loadOpenDays,
  type BookingRepository,
  type MoveRejection,
} from "./repository";
import { canClientCancel } from "./rules";
import { localDateSchema, localTimeSchema } from "./schemas";
import { addDays, todayLocal } from "./time";
import { REJECTION_MESSAGES } from "./validate";

// Clients moving their own confirmed booking to another free time, up to
// minNoticeHours before it (the same cut-off as cancelling online). The
// service, options, price and deposit stay as booked, and there's no limit on
// how often. Framework-free; the Server Actions add the session and IP.

// How the client proves it's theirs: the private link, Find my booking
// (ref + email), or a signed-in member's own booking (checked on the server
// against the session).
export type MoveAccess = ManageCredentials | { bookingId: string };

export type MoveDaysResult =
  | {
      ok: true;
      // The calendar's range: the first day that can have times through the
      // last bookable day.
      first: LocalDate;
      last: LocalDate;
      openDays: LocalDate[];
    }
  | { ok: false; error: string };

export type MoveSlotsResult =
  | { ok: true; slots: Slot[] }
  | { ok: false; error: string };

export type MoveResult =
  | { ok: true; booking: BookingSummary }
  | { ok: false; error: string; reason?: MoveRejection };

const GENERIC = "Something went wrong. Please try again.";
export const TOO_LATE =
  "This booking is too close to change online. Please contact us.";

export const MOVE_MESSAGES: Partial<Record<MoveRejection, string>> = {
  not_found: "We couldn't find that booking.",
  not_movable: "This booking can't be changed.",
  too_late: TOO_LATE,
  same_time: "That's already your appointment time.",
};

export function moveMessage(reason: MoveRejection): string {
  return (
    MOVE_MESSAGES[reason] ??
    REJECTION_MESSAGES[reason as keyof typeof REJECTION_MESSAGES] ??
    GENERIC
  );
}

// The booking behind a link, a ref + email, or a member's own booking id.
// A booking that isn't theirs is null, the same as a missing one.
export async function resolveMoveAccess(
  repo: BookingRepository,
  access: MoveAccess,
  memberId: string | undefined,
): Promise<Booking | null> {
  if ("bookingId" in access) {
    if (!memberId) return null;
    const booking = await repo.getBooking(access.bookingId);
    return booking?.memberId === memberId ? booking : null;
  }
  return findOwnBooking(repo, access);
}

export async function findMoveDays(
  repo: BookingRepository,
  booking: Booking,
  now: Date,
): Promise<MoveDaysResult> {
  try {
    const settings = await repo.getSettings();
    if (!canClientCancel(booking, settings, now)) {
      return { ok: false, error: TOO_LATE };
    }
    const today = todayLocal(now, settings.timezone);
    const first = todayLocal(
      new Date(now.getTime() + settings.minNoticeHours * 3_600_000),
      settings.timezone,
    );
    const last = addDays(today, settings.maxAdvanceDays);
    const openDays = await loadOpenDays(repo, {
      from: first,
      to: last,
      service: { active: true, durationMin: booking.service.durationMin },
      now,
      excludeBookingId: booking.id,
    });
    return { ok: true, first, last, openDays };
  } catch (error) {
    return { ok: false, error: failureMessage(error) };
  }
}

export async function findMoveSlots(
  repo: BookingRepository,
  booking: Booking,
  rawDate: unknown,
  now: Date,
): Promise<MoveSlotsResult> {
  const date = localDateSchema.safeParse(rawDate);
  if (!date.success) return { ok: false, error: GENERIC };
  try {
    const slots = await loadAvailableSlots(repo, {
      date: date.data,
      service: { active: true, durationMin: booking.service.durationMin },
      now,
      excludeBookingId: booking.id,
    });
    return { ok: true, slots };
  } catch (error) {
    return { ok: false, error: failureMessage(error) };
  }
}

const moveRequestSchema = z.object({
  date: localDateSchema,
  start: localTimeSchema,
});

export async function moveClientBooking(
  repo: BookingRepository,
  booking: Booking,
  raw: unknown,
  now: Date,
): Promise<MoveResult> {
  const request = moveRequestSchema.safeParse(raw);
  if (!request.success) return { ok: false, error: GENERIC };
  try {
    const result = await repo.moveBooking({
      id: booking.id,
      date: request.data.date,
      start: request.data.start,
      mode: "client",
      now,
    });
    if (!result.ok) {
      return { ok: false, error: moveMessage(result.reason), reason: result.reason };
    }
    const settings = await repo.getSettings();
    return { ok: true, booking: bookingSummary(result.booking, settings, now) };
  } catch (error) {
    return { ok: false, error: failureMessage(error) };
  }
}

function failureMessage(error: unknown): string {
  if (error instanceof BookingNotConfiguredError) {
    return "Online booking isn't open right now. Please contact us.";
  }
  console.error("Moving a booking failed", error);
  return GENERIC;
}
