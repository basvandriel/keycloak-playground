import type { ServiceKey } from './api';

export type ColumnFormat = 'currency' | 'number' | 'status';
export type ServiceIconName = 'orders' | 'inventory' | 'invoices';

export interface ServiceColumn {
  readonly key: string;
  readonly label: string;
  readonly format?: ColumnFormat;
}

export interface ServiceDefinition {
  readonly key: ServiceKey;
  readonly microservice: string;
  readonly title: string;
  readonly role: string;
  readonly actionLabel: string;
  readonly description: string;
  readonly icon: ServiceIconName;
  readonly columns: readonly ServiceColumn[];
}

export const SERVICES: readonly ServiceDefinition[] = [
  {
    key: 'a',
    microservice: 'service-a',
    title: 'Orders',
    role: 'service-a-access',
    actionLabel: 'Load orders',
    description: 'Order records from service-a. Only users with its realm role get a 200.',
    icon: 'orders',
    columns: [
      { key: 'id', label: 'Order' },
      { key: 'description', label: 'Item' },
      { key: 'amount_eur', label: 'Amount', format: 'currency' },
    ],
  },
  {
    key: 'b',
    microservice: 'service-b',
    title: 'Inventory',
    role: 'service-b-access',
    actionLabel: 'Load inventory',
    description: 'Stock levels from service-b. Role checks happen inside the microservice.',
    icon: 'inventory',
    columns: [
      { key: 'sku', label: 'SKU' },
      { key: 'product', label: 'Product' },
      { key: 'in_stock', label: 'In stock', format: 'number' },
    ],
  },
  {
    key: 'c',
    microservice: 'service-c',
    title: 'Invoices',
    role: 'service-c-access',
    actionLabel: 'Load invoices',
    description: 'Invoice records from service-c, reached with the same forwarded token.',
    icon: 'invoices',
    columns: [
      { key: 'invoice_id', label: 'Invoice' },
      { key: 'customer', label: 'Customer' },
      { key: 'total_eur', label: 'Total', format: 'currency' },
      { key: 'status', label: 'Status', format: 'status' },
    ],
  },
];

const currencyFormatter = new Intl.NumberFormat('en-IE', {
  style: 'currency',
  currency: 'EUR',
});
const numberFormatter = new Intl.NumberFormat('en-IE');

export function formatCell(value: unknown, format?: ColumnFormat): string {
  if (value === null || value === undefined) {
    return '—';
  }
  if (format === 'currency' && typeof value === 'number') {
    return currencyFormatter.format(value);
  }
  if (format === 'number' && typeof value === 'number') {
    return numberFormatter.format(value);
  }
  return String(value);
}
