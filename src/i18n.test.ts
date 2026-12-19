import { describe, expect, it } from 'vitest';
import { i18nDict, messagesFor } from './i18n';

function flattenKeys(obj: Record<string, unknown>, prefix = ''): string[] {
  const keys: string[] = [];
  for (const [key, value] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      keys.push(...flattenKeys(value as Record<string, unknown>, full));
    } else {
      keys.push(full);
    }
  }
  return keys.sort();
}

describe('i18n dictionary parity', () => {
  it('keeps identical key structure between zh-CN and en', () => {
    expect(flattenKeys(i18nDict['zh-CN'])).toEqual(flattenKeys(i18nDict.en));
  });

  it('resolves fallback language safely to zh-CN', () => {
    expect(messagesFor(undefined).nav.launch).toBe('启动');
    expect(messagesFor('en').nav.launch).toBe('Launch');
  });
});
