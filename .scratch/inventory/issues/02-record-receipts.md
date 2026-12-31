# 02: Record Receipts and show Balances

Status: ready-for-agent

Blocked by: 01 (Manage Products)

Parent: `.scratch/inventory/spec.md`

## What to build

A Storekeeper can record a Receipt with one or more Products. The Balance of each Product goes up and is visible to every Employee in the Product list and on the single Product. Every Employee can open a whole Movement. From the first Movement on, a Product cannot be deleted and its Unit cannot change.

Follow ADR 0003 for storage of quantities and calculation of the Balance. This ticket accepts only the kind `receipt`; ticket 03 adds `write_off`. The reference to a corrected Movement comes in ticket 05.

## Acceptance criteria

- [ ] `POST /movements` with `kind: "receipt"` answers 201 with the whole Movement: `id`, `kind`, `recordedAt`, `recordedBy`, `comment`, `lines`.
- [ ] `recordedBy` and `recordedAt` come from the server. Values for them in the body have no effect.
- [ ] `GET /movements/:id` returns the same Movement to all three Roles. An unknown or non-numeric id gives 404.
- [ ] All Product responses contain `balance`. It is `0` for a Product without Movements.
- [ ] Kilograms are accepted in steps of 0.1, including `0.1`, `0.3` and `1.1`. Three Receipts of `0.1` give a Balance of exactly `0.3`.
- [ ] `1.55` kilograms, `2.5` pieces, zero, a negative quantity and a quantity over the limit give 400. Nothing is rounded.
- [ ] No lines, more than 100 lines, a repeated Product or an unknown Product gives 400, and nothing is recorded.
- [ ] The comment is optional, is trimmed, and holds up to 1000 characters. An empty comment is returned as null.
- [ ] A Unit change on a Product with Movements gives 409 `unit_locked`. Sending the current Unit is allowed. Name and SKU can still change.
- [ ] Deletion of a Product with Movements gives 409 `product_has_movements`.
- [ ] A Movement still shows the name of an Employee who was deactivated later.
- [ ] No endpoint changes or deletes a Movement.
- [ ] Admin and Manager get 403 on `POST /movements`. Both new endpoints give 401 without a Session.
