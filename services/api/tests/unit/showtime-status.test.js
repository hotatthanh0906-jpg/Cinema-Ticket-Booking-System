import { describe, expect, it } from 'vitest';
import { effectiveStatus } from '../../src/modules/catalog/showtime-status.js';

const STARTS_AT = '2099-01-05T10:00:00.000Z';
const ENDS_AT = '2099-01-05T12:00:00.000Z';
const START_MS = Date.parse(STARTS_AT);
const END_MS = Date.parse(ENDS_AT);

describe('effectiveStatus', () => {
  it.each([
    ['draft before start', 'draft', START_MS - 60_000, 'draft'],
    ['draft after end', 'draft', END_MS + 60_000, 'draft'],
    ['cancelled before start', 'cancelled', START_MS - 60_000, 'cancelled'],
    ['cancelled after end', 'cancelled', END_MS + 60_000, 'cancelled'],
    ['on_sale 1ms before start', 'on_sale', START_MS - 1, 'on_sale'],
    ['on_sale at exact start boundary', 'on_sale', START_MS, 'started'],
    ['on_sale 1ms before end', 'on_sale', END_MS - 1, 'started'],
    ['on_sale at exact end boundary', 'on_sale', END_MS, 'completed'],
    ['on_sale after end', 'on_sale', END_MS + 60_000, 'completed'],
    ['started 1ms before end', 'started', END_MS - 1, 'started'],
    ['started at exact end boundary', 'started', END_MS, 'completed'],
    ['completed before start', 'completed', START_MS - 60_000, 'completed'],
    ['completed after end', 'completed', END_MS + 60_000, 'completed'],
  ])('computes %s', (_label, status, nowMs, expected) => {
    const show = { status, startsAt: STARTS_AT, endsAt: ENDS_AT };
    expect(effectiveStatus(show, new Date(nowMs))).toBe(expected);
  });

  it('accepts Date instances for startsAt and endsAt', () => {
    const show = {
      status: 'on_sale',
      startsAt: new Date(START_MS),
      endsAt: new Date(END_MS),
    };
    expect(effectiveStatus(show, new Date(START_MS - 1))).toBe('on_sale');
    expect(effectiveStatus(show, new Date(START_MS))).toBe('started');
    expect(effectiveStatus(show, new Date(END_MS))).toBe('completed');
  });
});
