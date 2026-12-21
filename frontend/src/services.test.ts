import { describe, expect, it } from 'vitest';
import { formatCell, SERVICES } from './services';

describe('SERVICES', () => {
  it('defines the three microservices with distinct roles', () => {
    expect(SERVICES.map((service) => service.key)).toEqual(['a', 'b', 'c']);
    expect(SERVICES.map((service) => service.role)).toEqual([
      'service-a-access',
      'service-b-access',
      'service-c-access',
    ]);
  });
});

describe('formatCell', () => {
  it('formats currency values in euro', () => {
    const formatted = formatCell(129, 'currency');
    expect(formatted).toContain('€');
    expect(formatted).toContain('129.00');
    expect(formatCell(1043.5, 'currency')).toContain('1,043.50');
  });

  it('formats numbers', () => {
    expect(formatCell(42, 'number')).toBe('42');
    expect(formatCell(1043.5, 'number')).toContain('1,043.5');
  });

  it('falls back to plain strings and an em dash for empty values', () => {
    expect(formatCell('ORD-1')).toBe('ORD-1');
    expect(formatCell(null)).toBe('—');
    expect(formatCell(undefined, 'currency')).toBe('—');
  });
});
