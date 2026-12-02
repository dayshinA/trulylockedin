import { formatLocalDate } from "@/lib/format";
import type { Slot } from "@/types/booking";

// Splits a day's times into the parts of the day people think in. On a day
// that closes after midnight, the late starts fall on the next date.
export function groupSlots(slots: Slot[], date: string | null): [string, Slot[]][] {
  const nextDay = slots.find((slot) => slot.date !== date)?.date;
  const groups: [string, Slot[]][] = [
    ["Morning", []],
    ["Afternoon", []],
    ["Evening", []],
    [
      nextDay
        ? `After midnight (${formatLocalDate(nextDay, "chip")})`
        : "After midnight",
      [],
    ],
  ];
  for (const slot of slots) {
    const hour = Number(slot.start.slice(0, 2));
    groups[
      slot.date !== date ? 3 : hour < 12 ? 0 : hour < 17 ? 1 : 2
    ][1].push(slot);
  }
  return groups.filter(([, group]) => group.length > 0);
}
