# 03: Record Write-offs

Status: ready-for-agent

Blocked by: 02 (Record Receipts and show Balances)

Parent: `.scratch/inventory/spec.md`

## What to build

A Storekeeper can record a Write-off with one or more Products, and their Balances go down. A Write-off that would make any Balance negative is refused as a whole, and the refusal names every Product that is short.

The Balance check and the insert run in one transaction, as ADR 0003 requires.

## Acceptance criteria

- [ ] `POST /movements` with `kind: "write_off"` answers 201 and lowers the Balance of each Product in it.
- [ ] A Write-off of exactly the whole Balance succeeds and leaves `0`. The Product stays in the list.
- [ ] A Write-off one step larger than the Balance gives 409 `insufficient_stock`, for pieces and for kilograms.
- [ ] If any Product is short, nothing is recorded and no Balance changes, including those of Products with enough stock.
- [ ] The message names every short Product by SKU, with the requested and the available quantity in its Unit.
- [ ] All validation and access rules of `POST /movements` from ticket 02 apply to Write-offs too.
