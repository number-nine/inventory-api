import type { Unit } from '../db/schema.js';

// Quantities are stored as integers in the smallest step of the Unit (ADR 0003).
const STEPS_PER_UNIT: Record<Unit, number> = { piece: 1, kilogram: 10 };

// Returns undefined when the quantity does not fit the step of the Unit. Never rounds:
// every valid value is exactly the double nearest to `steps / 10`, so the comparison
// accepts 1.1 (although 1.1 * 10 is not exactly 11) and refuses 1.55.
export function toStoredQuantity(unit: Unit, quantity: number): number | undefined {
  const steps = Math.round(quantity * STEPS_PER_UNIT[unit]);
  return fromStoredQuantity(unit, steps) === quantity ? steps : undefined;
}

export function fromStoredQuantity(unit: Unit, stored: number): number {
  return stored / STEPS_PER_UNIT[unit];
}
