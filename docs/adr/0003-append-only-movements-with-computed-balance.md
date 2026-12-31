# Append-only Movements with a computed Balance

Movements are only ever added: the API has no way to change or delete one. A mistake is fixed by a new Receipt or Write-off that refers to the mistaken Movement. The Balance of a Product is not stored. It is the sum of its Movement Lines (Receipts add, Write-offs subtract), so it cannot disagree with the history. Quantities are stored as integers in the smallest step of the Unit: whole pieces, or tenths of a kilogram (1.5 kg is stored as 15). The API accepts and returns quantities in the Unit itself (`1.5`), and rejects a value that does not fit the step instead of rounding it.

## Considered Options

- Balance stored on the Product and updated with each Movement: rejected, because the same fact would live in two places. Reads would be faster, but we expect only a few dozen Products.
- A third kind of Movement for corrections, with a signed quantity: rejected, because a correction always brings stock in or takes it out. The reference to the mistaken Movement keeps the difference between a real event and a fix visible.
- Quantities as floating-point numbers: rejected, because sums drift (`0.1 + 0.2 ≠ 0.3`) and the check against a negative Balance would become unreliable.

## Consequences

The Balance check and the insert of a Write-off must run in one transaction, so that two Write-offs cannot take the same stock. The Unit of a Product cannot change once it has Movement Lines, because the stored integers would change their meaning. A Unit with a finer step than 0.1 kg needs a data migration.
