import test from 'node:test';
import assert from 'node:assert/strict';
import { csvCell } from './hostBookingUtils.js';

test('csvCell quotes values and escapes embedded quotes', () => {
  assert.equal(csvCell('Nguyễn "Văn" A'), '"Nguyễn ""Văn"" A"');
  assert.equal(csvCell(null), '""');
  assert.equal(csvCell(1500000), '"1500000"');
});

test('csvCell neutralizes spreadsheet formulas from guest-entered text', () => {
  for (const value of ['=HYPERLINK("http://x")', '+1+1', '-2+3', '@SUM(A1)']) {
    assert.ok(csvCell(value).startsWith(`"'`), `${value} must be prefixed with an apostrophe`);
  }
});

test('check-in surcharge charges only people beyond the booked party', async () => {
  const { calcExtraGuestSurcharge } = await import('./hostBookingUtils.js');
  const room = { baseCapacity: 3, maxCapacity: 3, extraGuestAllowed: false, maxExtraChildren: 2, extraGuestFee: 200000, extraChildFee: 150000 };
  const booked = { adults: 2, tallChildren: 2, smallChildren: 1 };
  assert.equal(calcExtraGuestSurcharge(booked, room, 2, booked).totalSurcharge, 0);
  const oneMore = calcExtraGuestSurcharge({ adults: 2, tallChildren: 3, smallChildren: 0 }, room, 2, booked);
  assert.equal(oneMore.totalSurcharge, 300000);
  assert.equal(oneMore.alreadyPaid, 300000);
  assert.equal(calcExtraGuestSurcharge({ adults: 2, tallChildren: 2, smallChildren: 0 }, room, 2).totalSurcharge, 300000);
});
