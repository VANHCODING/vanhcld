const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const core = require('../assets/core.js');
const lunar = require('../assets/lunar.js');
const data = require('../assets/lunar-data.js');

test('All 11,323 civil dates match the independent Vietnamese lunar reference digest', () => {
  // Dấu kiểm của toàn bộ ngày từ bảng lịch Hồ Ngọc Đức, không chứa mã thư viện đó.
  const referenceDigest = 'a82a4b10a0b7765e0c12ca0ca6a1c27b34968598e47ed544c89f6c7037fa6faa';
  const rows = [];
  for (
    let epoch = core.parseDate('2020-01-01').epoch;
    epoch <= core.parseDate('2050-12-31').epoch;
    epoch++
  ) {
    const key = core.fromEpoch(epoch);
    const moon = lunar.toLunar(key);
    assert.ok(moon, key);
    assert.ok(moon.day >= 1 && moon.day <= moon.length, key);
    assert.equal(lunar.toSolar(moon.day, moon.month, moon.year, moon.leap), key, key);
    rows.push(`${key}:${[moon.day, moon.month, moon.year, Number(moon.leap)].join(',')}`);
  }
  assert.equal(rows.length, 11323);
  assert.equal(createHash('sha256').update(rows.join('\n')).digest('hex'), referenceDigest);
});
test('Every month has 29/30 days; each supported lunar year has 12 normal months and at most one leap month', () => {
  data
    .slice(0, -1)
    .forEach((row, index) => assert.ok([29, 30].includes(data[index + 1][0] - row[0])));
  for (let year = 2020; year <= 2050; year++) {
    const months = data.filter((row) => row[1] === year);
    assert.equal(months.filter((row) => !row[3]).length, 12, String(year));
    assert.ok(months.filter((row) => row[3]).length <= 1, String(year));
    assert.deepEqual(
      months.filter((row) => !row[3]).map((row) => row[2]),
      Array.from({ length: 12 }, (_, index) => index + 1),
    );
  }
});
test('Known Tet dates, UTC+7 divergence and 2033 leap-11 edge case', () => {
  const tet = [
    '2020-01-25',
    '2021-02-12',
    '2022-02-01',
    '2023-01-22',
    '2024-02-10',
    '2025-01-29',
    '2026-02-17',
    '2027-02-06',
    '2028-01-26',
    '2029-02-13',
    '2030-02-02',
    '2031-01-23',
    '2032-02-11',
    '2033-01-31',
    '2034-02-19',
  ];
  tet.forEach((date) => assert.equal(lunar.toSolar(1, 1, Number(date.slice(0, 4))), date));
  assert.equal(lunar.toLunar('2033-09-23').month, 9);
  assert.equal(lunar.toLunar('2033-09-23').leap, false);
  assert.equal(lunar.toLunar('2033-11-22').month, 11);
  assert.equal(lunar.toLunar('2033-12-22').month, 11);
  assert.equal(lunar.toLunar('2033-12-22').leap, true);
  assert.equal(lunar.toSolar(1, 2, 2023, true), '2023-03-22');
  assert.equal(lunar.yearName(2026), 'Bính Ngọ');
});
test('Last day of lunar year handles both 29-day and 30-day December', () => {
  assert.equal(lunar.toLunar('2025-01-28').day, 29);
  assert.ok(lunar.holidays('2025-01-28').some((item) => item.title.includes('Giao thừa')));
  assert.equal(lunar.toLunar('2024-02-09').day, 30);
  assert.ok(lunar.holidays('2024-02-09').some((item) => item.title.includes('Giao thừa')));
  assert.equal(
    lunar.holidays('2024-02-08').some((item) => item.title.includes('Giao thừa')),
    false,
  );
});
test('Every year has required lunar holidays, without duplicating them in leap months', () => {
  for (let year = 2020; year <= 2050; year++) {
    for (const [day, month, title] of [
      [1, 1, 'Mùng 1 Tết'],
      [2, 1, 'Mùng 2 Tết'],
      [3, 1, 'Mùng 3 Tết'],
      [15, 1, 'Rằm tháng Giêng'],
      [10, 3, 'Giỗ Tổ Hùng Vương'],
      [15, 7, 'Lễ Vu Lan'],
      [15, 8, 'Tết Trung Thu'],
    ]) {
      const date = lunar.toSolar(day, month, year);
      assert.ok(
        lunar.holidays(date).some((item) => item.title === title),
        `${year}: ${title}`,
      );
    }
  }
  assert.equal(
    lunar.holidays(lunar.toSolar(15, 7, 2044, true)).some((item) => item.title === 'Lễ Vu Lan'),
    false,
  );
});
test('All fixed Gregorian holidays repeat in all 31 years', () => {
  const dates = [
    '01-01',
    '02-14',
    '03-08',
    '04-30',
    '05-01',
    '06-01',
    '09-02',
    '10-20',
    '11-20',
    '12-24',
    '12-25',
  ];
  for (let year = 2020; year <= 2050; year++)
    for (const date of dates)
      assert.ok(lunar.holidays(`${year}-${date}`).some((item) => item.kind === 'solar'));
});
test('Invalid or out-of-table lunar conversions fail safely', () => {
  for (const date of [
    '2025-02-29',
    '2026-13-01',
    '2026-1-01',
    '1900-01-01',
    '2099-01-01',
    '',
    null,
  ])
    assert.equal(lunar.toLunar(date), null);
  assert.equal(lunar.toSolar(31, 1, 2026), null);
  assert.equal(lunar.toSolar(1, 1, 2026, true), null);
  assert.equal(lunar.toSolar(0, 1, 2026), null);
  assert.deepEqual(lunar.holidays(null), []);
});
