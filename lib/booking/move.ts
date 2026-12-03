import type { MoveRejection } from "./repository";
import { REJECTION_MESSAGES } from "./validate";

// Wording for a refused move. Only the salon moves bookings (admin booking
// page); clients contact the salon to change their time.

const GENERIC = "Something went wrong. Please try again.";

const MOVE_MESSAGES: Partial<Record<MoveRejection, string>> = {
  not_found: "We couldn't find that booking.",
  not_movable: "This booking can't be changed.",
  same_time: "That's already the booking's time.",
};

export function moveMessage(reason: MoveRejection): string {
  return (
    MOVE_MESSAGES[reason] ??
    REJECTION_MESSAGES[reason as keyof typeof REJECTION_MESSAGES] ??
    GENERIC
  );
}
