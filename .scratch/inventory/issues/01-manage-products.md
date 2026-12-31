# 01: Manage Products

Status: ready-for-agent

Blocked by: None (can start immediately)

Parent: `.scratch/inventory/spec.md`

## What to build

A Storekeeper can create, change and delete Products. Every Employee can list all Products and open one. A Product has a name, an SKU and a Unit. Responses do not contain a Balance yet; ticket 02 adds it.

Prefactor first: the parsing of a numeric id from the address now lives inside the Employees routes. Move it to shared code and use it in both places, without a change in behaviour.

## Acceptance criteria

- [ ] `POST /products` creates a Product and answers 201 with `id`, `name`, `sku`, `unit`.
- [ ] `GET /products` returns all Products ordered by SKU, and `GET /products/:id` returns one. All three Roles can use both.
- [ ] `PATCH /products/:id` changes any of `name`, `sku`, `unit`. An empty body gives 400.
- [ ] `DELETE /products/:id` answers 204, and the Product is gone from later requests.
- [ ] Name and SKU follow the validation rules in the spec. An SKU with Cyrillic letters or a space inside gives 400. The SKU is stored as typed, after trimming.
- [ ] An SKU that differs from an existing one only in case gives 409 `sku_taken`, on create and on update. A Product can change the case of its own SKU.
- [ ] A Unit other than `piece` or `kilogram` gives 400.
- [ ] An unknown or non-numeric id gives 404.
- [ ] Admin and Manager get 403 on create, update and delete. Every endpoint gives 401 without a Session.
- [ ] The existing Employees tests pass unchanged after the prefactor.
