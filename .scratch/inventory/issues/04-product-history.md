# 04: Show the history of a Product

Status: ready-for-agent

Blocked by: 02 (Record Receipts and show Balances)

Parent: `.scratch/inventory/spec.md`

## What to build

Every Employee can read the history of one Product, newest first and in pages, to see how its Balance came about and who recorded each change.

This ticket does not depend on ticket 03. If Write-offs already exist, cover them in the tests too. The reference to a corrected Movement comes in ticket 05.

## Acceptance criteria

- [ ] `GET /products/:id/movements` answers 200 with `{ items, nextBefore }` for all three Roles.
- [ ] Each item has `movementId`, `kind`, `quantity`, `recordedAt`, `recordedBy`, `comment`. The quantity is in the Unit of the Product.
- [ ] Only Movements that contain this Product are listed, newest first by Movement id.
- [ ] A page holds 50 items. `nextBefore`, passed as the `before` query parameter, gives the next page without gaps or repeats.
- [ ] `nextBefore` is null on the last page. This holds for histories of exactly 50 and of 51 entries.
- [ ] A Product without Movements gives an empty `items` and a null `nextBefore`.
- [ ] A `before` that is not a positive integer gives 400.
- [ ] An unknown or non-numeric Product id gives 404. A request without a Session gives 401.
