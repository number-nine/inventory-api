# 05: Record Corrections

Status: ready-for-agent

Blocked by: 03 (Record Write-offs), 04 (Show the history of a Product)

Parent: `.scratch/inventory/spec.md`

## What to build

A Storekeeper can fix a mistake with a Receipt or Write-off that refers to the mistaken Movement and explains the fix. Every Employee sees that reference on the Movement and in the history, so a Correction is not taken for real goods traffic.

A Correction is not a third kind of Movement: it changes Balances like any other Receipt or Write-off.

## Acceptance criteria

- [ ] `POST /movements` accepts an optional `correctsMovementId` with both kinds.
- [ ] A Correction without a comment, or with a blank one, gives 400.
- [ ] A reference to a Movement that does not exist gives 400, and nothing is recorded.
- [ ] A Correction may contain Products and quantities that are not in the corrected Movement. A Correction may itself be corrected.
- [ ] Movement responses and history items contain `correctsMovementId`. It is null for an ordinary Movement, including those recorded before this ticket.
- [ ] After a Receipt of 100 and a Write-off of 90 that corrects it, the Balance is 10 and the history shows both, with the reference on the Write-off.
- [ ] A Correction that would make a Balance negative gives 409 `insufficient_stock`.
- [ ] The corrected Movement itself stays unchanged.
