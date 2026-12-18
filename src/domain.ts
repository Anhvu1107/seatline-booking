import { z } from "zod";

export const rows = "ABCDEFGH".split("");
export const seats = rows.flatMap((row) =>
  Array.from({ length: 12 }, (_, n) => row + (n + 1)),
);
export const blocked = new Set(
  "A4 A5 A9 B1 B2 B7 B8 C5 C6 C7 C8 C10 D2 D3 D9 D10 E1 E5 E6 E7 E8 E11 E12 F3 F4 F10 G7 G8 H1 H2 H10 H11".split(
    " ",
  ),
);
export function price(id: string) {
  return "DEF".includes(id[0]) ? 18 : 12;
}
export const screenings = ["16:30", "19:30", "22:30"] as const;
export type Showtime = (typeof screenings)[number];
export const defaultShow: Showtime = "19:30";
export type State = {
  orders: { show?: Showtime; id: string; seats: string[]; total: number }[];
};
export const initial: State = { orders: [] };
export const schema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("reserve"),
    show: z.enum(screenings).optional(),
    seats: z.array(z.enum(seats)).min(1).max(6),
  }),
  z.strictObject({ type: z.literal("cancel"), id: z.string().min(1) }),
]);
export const forShow = (s: State, show: Showtime = defaultShow) =>
  s.orders.filter((o) => (o.show ?? defaultShow) === show);
export const preSold = (show: Showtime) =>
  new Set(
    [...blocked].map(
      (id) =>
        seats[
          (seats.indexOf(id) +
            (show === "16:30" ? 12 : show === "22:30" ? 30 : 0)) %
            seats.length
        ],
    ),
  );
export const taken = (s: State, show: Showtime = defaultShow) =>
  new Set([...preSold(show), ...forShow(s, show).flatMap((o) => o.seats)]);
export function best(s: State, count: number, show: Showtime = defaultShow) {
  const occupied = taken(s, show);
  // An aisle follows columns 3 and 9. Score by distance from the middle of the auditorium.
  const groups = seats.map((id, i) => ({
    group: seats.slice(i, i + count),
    score:
      Math.abs((i % 12) + (count - 1) / 2 - 5.5) +
      Math.abs(Math.floor(i / 12) - 4.5) * 1.4,
  }));
  return (
    groups
      .filter(
        ({ group }, i) =>
          group.length === count &&
          (i % 12) + count <= (i % 12 < 3 ? 3 : i % 12 < 9 ? 9 : 12) &&
          group.every((id) => !occupied.has(id)),
      )
      .sort((a, b) => a.score - b.score)[0]?.group ?? []
  );
}
export function apply(
  s: State,
  a: z.infer<typeof schema>,
  revision: number,
): State {
  if (a.type === "cancel") {
    if (!s.orders.some((o) => o.id === a.id))
      throw new RangeError("Booking no longer exists.");
    return { orders: s.orders.filter((o) => o.id !== a.id) };
  }
  const occupied = taken(s, a.show);
  if (
    new Set(a.seats).size !== a.seats.length ||
    a.seats.some((id) => occupied.has(id))
  )
    throw new RangeError("One or more seats are unavailable.");
  return {
    orders: [
      {
        show: a.show ?? defaultShow,
        id: "SL-" + String(revision).padStart(4, "0"),
        seats: a.seats,
        total: a.seats.reduce((sum, id) => sum + price(id), 0),
      },
      ...s.orders,
    ],
  };
}
export const report = (s: State, show: Showtime = defaultShow) => ({
  available: seats.length - taken(s, show).size,
  revenueUSD: forShow(s, show).reduce((sum, o) => sum + o.total, 0),
});

// Validate persisted data before it reaches a view.
export const savedState = z.object({
  orders: z.array(
    z.object({
      show: z.enum(screenings).optional(),
      id: z.string(),
      seats: z.array(z.enum(seats)).min(1).max(6),
      total: z.int().nonnegative(),
    }),
  ),
});
