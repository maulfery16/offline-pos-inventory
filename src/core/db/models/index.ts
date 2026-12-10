export { default as Product } from './Product';
export { default as InventoryBatch } from './InventoryBatch';
export { default as Transaction } from './Transaction';
export { default as TransactionItem } from './TransactionItem';
export { default as Unit } from './Unit';
export { default as Category } from './Category';
export { default as Brand } from './Brand';
export { default as CustomerGroup } from './CustomerGroup';
export { default as Customer } from './Customer';
export { default as UnitConversion } from './UnitConversion';
export { default as PriceTier } from './PriceTier';

import Product from './Product';
import InventoryBatch from './InventoryBatch';
import Transaction from './Transaction';
import TransactionItem from './TransactionItem';
import Unit from './Unit';
import Category from './Category';
import Brand from './Brand';
import CustomerGroup from './CustomerGroup';
import Customer from './Customer';
import UnitConversion from './UnitConversion';
import PriceTier from './PriceTier';

/** Feature: master-pelanggan, Task 2.2 */
export const modelClasses = [Product, InventoryBatch, Transaction, TransactionItem, Unit, Category, Brand, CustomerGroup, Customer, UnitConversion, PriceTier];
