# Warehouse Inventory

An API for warehouse staff to work with inventory. Access is limited to authenticated employees.

## Language

**Employee**:
A person who works at the warehouse and can sign in to the API. Employees are added only by an Admin.
_Avoid_: User, account, staff member

**Role**:
The single kind of access an Employee has: Admin, Storekeeper or Manager.
_Avoid_: Permission level, group

**Admin**:
The Role that can add and manage Employees. The first Employee in a new database is an Admin.
_Avoid_: Administrator, superuser

**Storekeeper**:
The Role of an Employee who works with the stock in the warehouse (комірник).
_Avoid_: Warehouse worker, clerk

**Manager**:
The Role of an Employee who oversees warehouse work.
_Avoid_: Supervisor

**Session**:
The period in which a signed-in Employee is recognised. A Session lasts seven days from sign-in and is never extended. Removing a Session signs the Employee out.
_Avoid_: Login, token

**Product**:
A kind of goods that the warehouse keeps, with a name, an SKU and a Unit.
_Avoid_: Item, goods, article

**SKU**:
The unique code that Employees give a Product to identify it (артикул). Letter case does not distinguish two SKUs.
_Avoid_: Article number, product code

**Unit**:
The measure in which a Product is counted: piece or kilogram. Pieces are always whole; kilograms go in steps of 0.1.
_Avoid_: Measure, unit of measure

**Movement**:
One recorded document (накладна) that changes the stock of one or more Products, together with the Employee who recorded it. A Movement is never changed or deleted.
_Avoid_: Transaction, operation, invoice

**Movement Line**:
The part of a Movement that states the quantity of one Product.
_Avoid_: Position, row, entry

**Receipt**:
A Movement that brings Products into the warehouse (прихід).
_Avoid_: Delivery, income, arrival

**Write-off**:
A Movement that takes Products out of the warehouse for any reason (списання, розхід).
_Avoid_: Issue, shipment, expense

**Balance**:
The quantity of a Product that is in the warehouse now. It is never negative.
_Avoid_: Stock level, remainder, inventory

**Correction**:
A Receipt or Write-off that refers to an earlier, mistaken Movement and explains what it fixes. It is not a third kind of Movement.
_Avoid_: Adjustment, reversal, cancellation
