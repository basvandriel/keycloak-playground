import type { ReactNode } from 'react';
import type { ServiceIconName } from '../services';

export function BrandMark() {
  return (
    <svg className="brand-mark" viewBox="0 0 32 32" role="img" aria-label="Keycloak Playground">
      <rect width="32" height="32" rx="9" fill="currentColor" />
      <path
        d="M16 6.5 24 9.6v6.1c0 4.7-3.2 8.2-8 9.8-4.8-1.6-8-5.1-8-9.8V9.6L16 6.5Z"
        fill="none"
        stroke="#fff"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <circle cx="16" cy="14.5" r="2.4" fill="#fff" />
      <path d="M16 16.9v4" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

const ICONS: Record<ServiceIconName, ReactNode> = {
  orders: (
    <>
      <path d="M8 4h8a2 2 0 0 1 2 2v14l-2.5-1.5L13 20l-2.5-1.5L8 20l-2.5-1.5L3 20V6a2 2 0 0 1 2-2h3Z" />
      <path d="M7 9h7M7 13h7" />
    </>
  ),
  inventory: (
    <>
      <path d="M12 3 4 7v10l8 4 8-4V7l-8-4Z" />
      <path d="M4 7l8 4 8-4M12 11v10" />
    </>
  ),
  invoices: (
    <>
      <path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3Z" />
      <path d="M9 8h6M9 12h6M9 16h4" />
    </>
  ),
};

export function ServiceIcon({ name }: { name: ServiceIconName }) {
  return (
    <svg
      className="service-icon"
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {ICONS[name]}
    </svg>
  );
}
