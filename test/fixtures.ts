import type { apply } from "../src/domain";
type Action = Parameters<typeof apply>[1];
export const example: Action = { type: "reserve", seats: ["D6", "D7"] };
export const rejected: Action = { type: "reserve", seats: ["A4"] };
