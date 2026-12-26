import { test } from "node:test";
import assert from "node:assert/strict";
import { minorUnits, money, series } from "./reports.ts";

test("refunds, unlike currencies, UTC day boundaries and integer precision", () => {
  const data = series(
    [
      { currency: "USD", amount: "9007199254740999", at: 86401 },
      { currency: "USD", amount: "-100", at: 86402 },
      { currency: "JPY", amount: "101", at: 86401 },
      { currency: "USD", amount: "10", at: 86399 },
    ],
    1,
    86403000,
  );
  assert.equal(data.length, 2);
  assert.equal(money(data[0].total, "USD", "stripe"), "USD 90071992547408.99");
  assert.equal(money(data[1].total, "JPY", "stripe"), "JPY 101");
  assert.equal(money(-10n, "KWD", "paddle"), "KWD −0.010");
  assert.equal(money(200n, "ISK", "stripe"), "ISK 2.00");
  assert.deepEqual(series([], 7), []);
});

test("shop decimal conversion preserves cents, zeroes and subunits", () => {
  assert.equal(minorUnits("900719925474099.01", "USD"), "90071992547409901");
  assert.equal(minorUnits("-12.3000", "KWD"), "-12300");
  assert.equal(minorUnits("10.00", "JPY"), "10");
  assert.throws(() => minorUnits("10.03", "JPY"));
  assert.throws(() => minorUnits("5e22", "USD"));
});
