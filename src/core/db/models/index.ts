export { default as Product } from './Product';
export { default as InventoryBatch } from './InventoryBatch';
export { default as Transaction } from './Transaction';
export { default as TransactionItem } from './TransactionItem';
export { default as Unit } from './Unit';

import Product from './Product';
import InventoryBatch from './InventoryBatch';
import Transaction from './Transaction';
import TransactionItem from './TransactionItem';
import Unit from './Unit';

export const modelClasses = [Product, InventoryBatch, Transaction, TransactionItem, Unit];
