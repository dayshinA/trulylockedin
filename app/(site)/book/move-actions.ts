"use server";

import { refresh } from "next/cache";

import type { Booking } from "@/types/booking";
import { getMember } from "@/lib/auth/member-dal";
import {
  findMoveDays,
  findMoveSlots,
  moveClientBooking,
  resolveMoveAccess,
  type MoveAccess,
  type MoveDaysResult,
  type MoveResult,
  type MoveSlotsResult,
} from "@/lib/booking/move";
import { docIdSchema } from "@/lib/booking/schemas";
import { bookingRepository } from "@/lib/booking/server";
import { clientKey } from "@/lib/client-key";
import { notifyBooking } from "@/lib/email/booking-emails";
import { createRateLimiter } from "@/lib/rate-limit";

// Clients moving their own booking: from the private link, Find my booking or
// their account. Every call re-checks that the booking is theirs.

// Ref + email guesses made while browsing days and times. Looser than
// "booking-lookup" because each tap on a day is a call.
const browseLimiter = createRateLimiter({
  name: "booking-move-browse",
  limit: 60,
  windowMs: 10 * 60_000,
});
// The moves themselves, whichever way in.
const moveLimiter = createRateLimiter({
  name: "booking-move",
  limit: 10,
  windowMs: 10 * 60_000,
});

const NOT_FOUND = "We couldn't find that booking.";
const TOO_MANY = "Too many attempts. Please try again in a few minutes.";

// Only the fields each kind of access needs, as plain strings.
function parseAccess(raw: unknown): MoveAccess | null {
  if (typeof raw !== "object" || raw === null) return null;
  const input = raw as Record<string, unknown>;
  if ("bookingId" in input) {
    const id = docIdSchema.safeParse(input.bookingId);
    return id.success ? { bookingId: id.data } : null;
  }
  if (typeof input.ref !== "string") return null;
  if (typeof input.token === "string") {
    return { ref: input.ref, token: input.token };
  }
  if (typeof input.email === "string") {
    return { ref: input.ref, email: input.email };
  }
  return null;
}

type Resolved =
  | { ok: true; booking: Booking; access: MoveAccess }
  | { ok: false; error: string };

async function resolve(raw: unknown, limited: boolean): Promise<Resolved> {
  const access = parseAccess(raw);
  if (!access) return { ok: false, error: NOT_FOUND };
  if (
    limited &&
    "email" in access &&
    !(await browseLimiter.hit(await clientKey()))
  ) {
    return { ok: false, error: TOO_MANY };
  }
  const member = "bookingId" in access ? await getMember() : null;
  const booking = await resolveMoveAccess(
    bookingRepository(),
    access,
    member?.uid,
  );
  return booking
    ? { ok: true, booking, access }
    : { ok: false, error: NOT_FOUND };
}

export async function getMoveDays(access: unknown): Promise<MoveDaysResult> {
  const found = await resolve(access, true);
  if (!found.ok) return { ok: false, error: found.error };
  return findMoveDays(bookingRepository(), found.booking, new Date());
}

export async function getMoveSlots(
  access: unknown,
  date: unknown,
): Promise<MoveSlotsResult> {
  const found = await resolve(access, true);
  if (!found.ok) return { ok: false, error: found.error };
  return findMoveSlots(bookingRepository(), found.booking, date, new Date());
}

export async function moveMyBooking(
  access: unknown,
  to: { date: unknown; start: unknown },
): Promise<MoveResult> {
  if (!(await moveLimiter.hit(await clientKey()))) {
    return { ok: false, error: TOO_MANY };
  }
  const found = await resolve(access, false);
  if (!found.ok) return { ok: false, error: found.error };
  const result = await moveClientBooking(
    bookingRepository(),
    found.booking,
    to,
    new Date(),
  );
  if (result.ok) {
    notifyBooking({ kind: "moved", id: found.booking.id });
    // The account page lists bookings from the server.
    if ("bookingId" in found.access) refresh();
  }
  return result;
}
