# Inventory: Products, Movements and Balances

Status: ready-for-agent

Terms are defined in `GLOSSARY.md`. The storage model is explained in `docs/adr/0003-append-only-movements-with-computed-balance.md`.

## Problem Statement

The API knows who works at the warehouse, but nothing about what is in it. Storekeepers cannot record goods that arrive or leave. Nobody can see how much of a Product is in stock, how that quantity came about, or who recorded each change.

## Solution

Storekeepers keep a list of Products and record Movements: a Receipt brings Products in, a Write-off takes them out. One Movement is one document with one or more Products. Every Employee can see the current Balance of all Products, the history of one Product, and a whole Movement. A Balance never goes below zero. Movements are permanent, and a mistake is fixed by a Correction that refers to the mistaken Movement.

## User Stories

### Products

1. As a Storekeeper, I want to create a Product with a name, an SKU and a Unit, so that I can record its Movements.
2. As a Storekeeper, I want an SKU that is already taken to be refused, so that one SKU always means one Product.
3. As a Storekeeper, I want `ab-1` and `AB-1` to count as the same SKU, so that a typing difference does not create a duplicate.
4. As a Storekeeper, I want an SKU with Cyrillic letters to be refused, so that look-alike letters do not create a hidden duplicate.
5. As a Storekeeper, I want to change the name or SKU of a Product at any time, so that I can fix a typo.
6. As a Storekeeper, I want to change the Unit of a Product that has no Movements, so that I can fix a wrong choice early.
7. As a Storekeeper, I want a change of Unit to be refused once the Product has Movements, so that the history keeps its meaning.
8. As a Storekeeper, I want to delete a Product that has no Movements, so that I can remove one created by mistake.
9. As a Storekeeper, I want deletion of a Product with Movements to be refused, so that history is never lost.

### Balances

10. As an Employee of any Role, I want to list all Products with their Balances, so that I know what is in the warehouse.
11. As an Employee of any Role, I want Products with a zero Balance in the list, so that I can see what has run out.
12. As an Employee of any Role, I want the list ordered by SKU, so that I can find a Product easily.
13. As an Employee of any Role, I want to open one Product with its Balance, so that I can check it alone.

### Recording Movements

14. As a Storekeeper, I want to record a Receipt with one or more Products, so that one document is one record.
15. As a Storekeeper, I want to record a Write-off with one or more Products, so that goods that leave are taken off the Balance.
16. As a Storekeeper, I want to record goods returned from a shop as a Receipt, so that they are in stock again.
17. As a Storekeeper, I want a Write-off larger than the Balance to be refused, so that the Balance is never negative.
18. As a Storekeeper, I want the whole Write-off refused if one Product is short, so that no document is half recorded.
19. As a Storekeeper, I want the refusal to name every Product that is short, so that I can fix the document in one go.
20. As a Storekeeper, I want to write off exactly the whole Balance, so that a Product can reach zero.
21. As a Storekeeper, I want to enter kilograms in steps of 0.1, so that I can record weighed goods.
22. As a Storekeeper, I want `1.55` kilograms or `2.5` pieces to be refused and not rounded, so that the record matches what I entered.
23. As a Storekeeper, I want a document that lists a Product twice to be refused, so that an entry mistake is caught.
24. As a Storekeeper, I want to add a comment to any Movement, so that I can note a reason or a paper document number.
25. As a Storekeeper, I want my name and the time saved automatically, so that I do not enter them and cannot get them wrong.

### Corrections

26. As a Storekeeper, I want to record a Receipt or Write-off that refers to a mistaken Movement, so that the Balance becomes right again.
27. As a Storekeeper, I want a comment to be required on a Correction, so that others understand the fix.
28. As a Storekeeper, I want a reference to a Movement that does not exist to be refused, so that every Correction leads somewhere.
29. As a Manager, I want a Correction to be distinguishable from an ordinary Movement, so that I do not take a fix for real goods traffic.
30. As a Manager, I want it to be impossible to change or delete a Movement, so that I can trust the history.

### History

31. As an Employee of any Role, I want the history of one Product, newest first, so that I can see how its Balance came about.
32. As an Employee of any Role, I want each history entry to show who recorded it, when, the kind, the quantity, the comment and the corrected Movement, so that I can trace a change.
33. As an Employee of any Role, I want the history in pages, so that a long history stays usable.
34. As an Employee of any Role, I want to open a whole Movement, so that I can see the other Products in the same document.
35. As a Manager, I want Movements to keep the name of a deactivated Employee, so that the history stays complete.

### Access

36. As an Admin, I want only Storekeepers to change Products and record Movements, so that duties stay separate.
37. As an Admin, I want to read Products, Balances and history, so that I can answer questions about them.
38. As an Admin, I want every inventory request without a Session to be refused, so that stock data is not public.

## Implementation Decisions

### Modules

- Two new features: **products** and **movements**. Both routers are mounted after the authentication middleware.
- Features must not import each other. The Balance calculation and the quantity conversion are used by both, so they live in shared code.
- The existing Role check, body validation and application error are reused. No new dependencies.

### Schema

- **Products**: id, name, SKU, Unit (`piece` or `kilogram`). Unique index on the lower-cased SKU.
- **Movements**: id, kind (`receipt` or `write_off`), the Employee who recorded it, time of recording, optional comment, optional reference to the corrected Movement.
- **Movement Lines**: Movement, Product, integer quantity greater than zero. A Product occurs at most once per Movement. Indexed by Product.
- All references are foreign keys without cascading deletes.
- Generated migrations only: one in each ticket that changes the schema, so that every ticket works on its own. Existing tables from other features do not change.

### Quantities and Balance

- The stored integer is whole pieces or tenths of a kilogram. The API accepts and returns JSON numbers in the Unit.
- The step check must tolerate binary floating point: every valid one-decimal value, such as `1.1` or `0.3`, is accepted. More decimals are refused, never rounded.
- A quantity is always positive. The kind gives the direction.
- The Balance is the sum of Receipt lines minus the sum of Write-off lines, computed on read. It is `0` for a Product without lines.
- The Balance check and the insert run in one synchronous transaction. So do the "has Movements" check and the Unit change or deletion that depends on it.

### API contract

| Request                       | Roles       | Success                          |
| ----------------------------- | ----------- | -------------------------------- |
| `GET /products`               | all         | 200, all Products ordered by SKU |
| `GET /products/:id`           | all         | 200, one Product                 |
| `POST /products`              | Storekeeper | 201, the Product                 |
| `PATCH /products/:id`         | Storekeeper | 200, the Product                 |
| `DELETE /products/:id`        | Storekeeper | 204                              |
| `GET /products/:id/movements` | all         | 200, one page of history         |
| `POST /movements`             | Storekeeper | 201, the whole Movement          |
| `GET /movements/:id`          | all         | 200, the whole Movement          |

- A **Product** has `id`, `name`, `sku`, `unit`, `balance`.
- A **Movement** has `id`, `kind`, `recordedAt` (ISO 8601, UTC), `recordedBy` (`id`, `name`), `comment` or null, `correctsMovementId` or null, and `lines`. Each line has `productId`, `name`, `sku`, `unit`, `quantity`. Names and SKUs are the current ones, not a snapshot.
- A **history entry** has `movementId`, `kind`, `quantity`, `recordedAt`, `recordedBy`, `comment`, `correctsMovementId`.
- History pages hold 50 entries, newest first by Movement id. The response is `{ items, nextBefore }`. The client passes `nextBefore` as the `before` query parameter to get the next page. It is null on the last page. A `before` that is not a positive integer gives 400.
- `POST /movements` accepts `kind`, `lines` (`productId`, `quantity`), optional `comment`, optional `correctsMovementId`. The recorder and time always come from the server.
- `PATCH /products/:id` accepts any of `name`, `sku`, `unit`, and needs at least one. Sending the current Unit is not a change and is allowed.

### Validation

- Name: trimmed, 1 to 200 characters.
- SKU: trimmed, 1 to 64 characters, only Latin letters, digits, `-`, `_`, `.` and `/`. Stored as typed.
- Comment: trimmed, up to 1000 characters. An empty comment counts as absent.
- Lines: 1 to 100 per Movement. Quantity: up to 1,000,000 in the Unit.
- The corrected Movement must exist. Its Products and quantities are not compared with the Correction. A Correction may itself be corrected.

### Errors

The existing error shape stays as it is.

| Status | Code                    | When                                                                                                                                          |
| ------ | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| 400    | `validation_error`      | Invalid body or query, wrong quantity step, repeated Product, unknown Product or corrected Movement in the body, Correction without a comment |
| 401    | `unauthorized`          | No valid Session                                                                                                                              |
| 403    | `forbidden`             | The Role may not do this                                                                                                                      |
| 404    | `not_found`             | Unknown Product or Movement in the address                                                                                                    |
| 409    | `sku_taken`             | Another Product has this SKU                                                                                                                  |
| 409    | `unit_locked`           | Unit change on a Product with Movements                                                                                                       |
| 409    | `product_has_movements` | Deletion of a Product with Movements                                                                                                          |
| 409    | `insufficient_stock`    | A Write-off exceeds a Balance. The message names each short Product by SKU, with requested and available quantities                           |

## Testing Decisions

- **One seam: the HTTP API.** Tests send requests to the app built on an in-memory database with all migrations applied. This is the existing seam; no new one is needed.
- A good test checks only what a client sees: status, body, and the result of later requests. It does not read Movement tables or call internal functions. For example, after a refused Write-off the test reads the Balances and history through the API and finds them unchanged.
- Test data for Employees may be inserted directly, as the existing tests do. Products and Movements are created through the API.
- Both features are tested. Prior art: the Employees tests, which cover sign-in per Role, 401 and 403 cases, conflicts and validation.
- Cases that need particular care:
  - decimal steps: `0.1`, `0.3` and `1.1` are accepted, and three Receipts of `0.1` give a Balance of exactly `0.3`;
  - a Write-off of the exact Balance succeeds, and one step more is refused;
  - a multi-line Write-off with several short Products changes nothing and names them all;
  - SKU conflicts that differ only in case, on both create and update;
  - history of exactly 50 and of 51 entries;
  - no endpoint changes or deletes a Movement.

## Out of Scope

- More than one warehouse, and storage zones or bins.
- Archiving Products that are no longer used.
- A journal of all Movements across Products.
- Supplier, recipient and paper document number as separate fields.
- Backdated Movements.
- A fixed list of Write-off reasons.
- Protection against the same request being sent twice. A duplicate is fixed with a Correction.
- Search, filters and pages for the Product list. A few dozen Products are expected.
- Prices, reservations, minimum stock levels and reports.
- Changes to Employee management.

## Further Notes

- If one document overstated one Product and understated another, the fix takes two Corrections: a Write-off and a Receipt.
- A Correction can be refused with `insufficient_stock` if the wrongly received goods have already been written off.
