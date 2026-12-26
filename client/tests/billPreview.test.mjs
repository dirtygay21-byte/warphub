import test from "node:test";
import assert from "node:assert/strict";
import { billPreview } from "../src/components/pages/Admin/Reservations/components/billPreview.ts";

const bill = { baseAmount: 500, paidAmount: 300, armyRentalAmount: 0, discounts: [] };
const lines = [{ unitPrice: 500, share: 2 }, { unitPrice: 1000, share: 1 }];

test("combines services and subtracts partial payment", () => {
  assert.deepEqual(billPreview(bill, lines), { added: 2000, total: 2500, discount: 0, balance: 2200 });
});
test("discounts apply sequentially with rental before extra hours", () => {
  const result = billPreview({ ...bill, armyRentalAmount: 500, extraTime: { amount: 250 },
    discounts: [{ percent: 10 }, { amount: 200 }] }, lines);
  assert.deepEqual(result, { added: 2000, total: 2750, discount: 500, balance: 2450 });
});
test("overpayment is distinguishable from a remaining balance", () => {
  assert.equal(billPreview({ ...bill, discounts: [{ amount: 900 }] }, []).balance, -300);
});
test("rounds each line before addition", () => {
  assert.equal(billPreview(bill, Array(3).fill({ unitPrice: 1000, share: 1 / 3 })).added, 999.99);
});
