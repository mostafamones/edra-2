import assert from "node:assert/strict";
import { test } from "node:test";

import { egyptianPhonePrefix, normalizeEgyptianPhone, westernDigits } from "./phone.ts";

test("Egyptian mobile numbers normalize to E.164 in every accepted form", () => {
  for (const input of ["1001234567", "01001234567", "+201001234567", "201001234567", "00201001234567", " 100 123 4567 ", "(010) 0123-4567", "010.0123.4567"]) {
    assert.equal(normalizeEgyptianPhone(input), "+201001234567", input);
  }
  assert.equal(normalizeEgyptianPhone("01112345678"), "+201112345678");
  assert.equal(normalizeEgyptianPhone("01212345678"), "+201212345678");
  assert.equal(normalizeEgyptianPhone("01512345678"), "+201512345678");
});

test("Arabic-Indic and Persian digits are accepted", () => {
  assert.equal(westernDigits("٠١٢۳۴"), "01234");
  assert.equal(normalizeEgyptianPhone("٠١٠٠١٢٣٤٥٦٧"), "+201001234567");
  assert.equal(normalizeEgyptianPhone("۰۱۰۰۱۲۳۴۵۶۷"), "+201001234567");
});

test("non-mobile, foreign and malformed numbers are rejected", () => {
  for (const input of ["", "   ", "0100123456", "010012345678", "01301234567", "0223456789", "+441001234567", "phone", "010-abc-4567", "+20 100 123 4567 9"]) {
    assert.equal(normalizeEgyptianPhone(input), null, input);
  }
});

test("the Egyptian prefix follows typing and autofill without changing the editable number", () => {
  for (const value of ["", "1001234567", "١٠٠"]) assert.equal(egyptianPhonePrefix(value), "+20");
  for (const value of ["+201001234567", "010", "(٠١٠)", "۲۰۱۰", "0020"]) assert.equal(egyptianPhonePrefix(value), undefined);
});
