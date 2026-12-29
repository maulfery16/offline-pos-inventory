export { useCustomerGroups } from './hooks/useCustomerGroups';
export { newCustomerGroupSchema, editCustomerGroupSchema } from './schemas';
export type { NewCustomerGroupInput, EditCustomerGroupInput } from './schemas';
export {
  sortCustomerGroups,
  compareCustomerGroups,
  type SortableCustomerGroup,
} from './lib/sortCustomerGroups';
export {
  calculateDiscount,
  calculateGroupDiscount,
  type DiscountResult,
} from './lib/calculateDiscount';
