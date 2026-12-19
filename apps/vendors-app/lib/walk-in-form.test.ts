import { describe, expect, test } from 'bun:test';

import { walkInBlocker, walkInPricePaise, walkInPriceTyping } from './walk-in-form';

const base = { picked: 1, other: null, hasCustomer: true, needsTime: false };

describe('the walk-in price (B13)', () => {
  test('commas and spaces never make it NaN', () => {
    expect(walkInPricePaise('1,500')).toBe(150_000);
    expect(walkInPricePaise('1 500')).toBe(150_000);
    expect(walkInPricePaise('₹1,500.50')).toBe(150_050);
    expect(walkInPricePaise('1500')).toBe(150_000);
  });

  test('not a price is null, not NaN', () => {
    expect(walkInPricePaise('')).toBeNull();
    expect(walkInPricePaise('1.5.0')).toBeNull();
    expect(walkInPricePaise('0')).toBeNull();
    expect(walkInPricePaise('9999999')).toBeNull();
  });

  test('typing keeps the commas and spaces, drops letters', () => {
    expect(walkInPriceTyping('1,500')).toBe('1,500');
    expect(walkInPriceTyping('1 500')).toBe('1 500');
    expect(walkInPriceTyping('Rs 1500')).toBe(' 1500');
  });
});

describe('why Save is greyed (B13)', () => {
  test('nothing in the way', () => {
    expect(walkInBlocker(base)).toBeNull();
    expect(walkInBlocker({ ...base, picked: 0, other: { label: 'Polish', rupees: '1,500' } })).toBeNull();
  });

  test('no customer first, as the form reads', () => {
    expect(walkInBlocker({ ...base, picked: 0, hasCustomer: false })).toBe('Add a number plate or phone');
  });

  test('no service, or an unfinished "Other"', () => {
    expect(walkInBlocker({ ...base, picked: 0 })).toBe('Pick a service, or add one under “Other”');
    expect(walkInBlocker({ ...base, picked: 0, other: { label: '', rupees: '500' } })).toBe('Type the job under “Other”');
    expect(walkInBlocker({ ...base, picked: 0, other: { label: 'Polish', rupees: '' } })).toBe('Add a price for the “Other” job');
    // A picked service is enough; an empty "Other" beside it is left out of the job.
    expect(walkInBlocker({ ...base, other: { label: '', rupees: '' } })).toBeNull();
  });

  test('a time still to pick', () => {
    expect(walkInBlocker({ ...base, needsTime: true })).toBe('Pick a time');
  });
});
