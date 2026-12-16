/* Chuyển đổi theo ngày dân sự: UTC chỉ là trục đánh số ngày, lịch âm theo UTC+7. */
const NhipLunar = (() => {
  'use strict';
  const data =
    typeof module !== 'undefined' && module.exports ? require('./lunar-data.js') : NhipLunarData;
  const SOLAR_HOLIDAYS = {
    '01-01': 'Tết Dương lịch',
    '02-14': 'Valentine',
    '03-08': 'Quốc tế Phụ nữ',
    '04-30': 'Giải phóng miền Nam',
    '05-01': 'Quốc tế Lao động',
    '06-01': 'Quốc tế Thiếu nhi',
    '09-02': 'Quốc khánh',
    '10-20': 'Phụ nữ Việt Nam',
    '11-20': 'Nhà giáo Việt Nam',
    '12-24': 'Đêm Giáng sinh',
    '12-25': 'Giáng sinh',
  };
  const LUNAR_HOLIDAYS = {
    '1-1': 'Mùng 1 Tết',
    '1-2': 'Mùng 2 Tết',
    '1-3': 'Mùng 3 Tết',
    '1-15': 'Rằm tháng Giêng',
    '3-10': 'Giỗ Tổ Hùng Vương',
    '7-15': 'Lễ Vu Lan',
    '8-15': 'Tết Trung Thu',
  };
  function toLunar(dateKey) {
    if (typeof dateKey !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return null;
    const [year, month, day] = dateKey.split('-').map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day
    )
      return null;
    const epoch = date.getTime() / 86400000;
    if (epoch < data[0][0] || epoch >= data[data.length - 1][0]) return null;
    let lower = 0;
    let upper = data.length - 1;
    while (lower + 1 < upper) {
      const middle = Math.floor((lower + upper) / 2);
      if (data[middle][0] <= epoch) lower = middle;
      else upper = middle;
    }
    const start = data[lower];
    return {
      day: epoch - start[0] + 1,
      month: start[2],
      year: start[1],
      leap: !!start[3],
      length: data[lower + 1][0] - start[0],
    };
  }
  function toSolar(day, month, year, leap = false) {
    const index = data.findIndex((row) => row[1] === year && row[2] === month && !!row[3] === leap);
    if (
      index < 0 ||
      index >= data.length - 1 ||
      !Number.isInteger(day) ||
      day < 1 ||
      day > data[index + 1][0] - data[index][0]
    )
      return null;
    return new Date((data[index][0] + day - 1) * 86400000).toISOString().slice(0, 10);
  }
  function holidays(dateKey, lunar = toLunar(dateKey)) {
    if (!lunar) return [];
    const items = [];
    const solar = SOLAR_HOLIDAYS[dateKey.slice(5)];
    if (solar) items.push({ title: solar, kind: 'solar' });
    if (!lunar.leap) {
      const title = LUNAR_HOLIDAYS[`${lunar.month}-${lunar.day}`];
      if (title) items.push({ title, kind: 'lunar' });
      if (lunar.month === 12 && lunar.day === lunar.length)
        items.push({ title: `Giao thừa · ${lunar.day} Tết`, kind: 'lunar' });
    }
    return items;
  }
  const yearName = (year) =>
    `${['Giáp', 'Ất', 'Bính', 'Đinh', 'Mậu', 'Kỷ', 'Canh', 'Tân', 'Nhâm', 'Quý'][(year + 6) % 10]} ${['Tý', 'Sửu', 'Dần', 'Mão', 'Thìn', 'Tỵ', 'Ngọ', 'Mùi', 'Thân', 'Dậu', 'Tuất', 'Hợi'][(year + 8) % 12]}`;
  return { toLunar, toSolar, holidays, yearName };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = NhipLunar;
