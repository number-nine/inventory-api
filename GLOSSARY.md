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
