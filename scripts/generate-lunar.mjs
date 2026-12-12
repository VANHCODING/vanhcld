import { CalendarVietnamese } from 'date-chinese';
import { julian } from 'astronomia';
import { writeFile } from 'node:fs/promises';

// Chỉ dùng khi phát triển. Bản deploy sử dụng bảng ngày tính sẵn, không tải thư viện.
const calendar = new CalendarVietnamese();
const newMoons = [];
for (let epoch = Date.UTC(2018, 11, 1); epoch < Date.UTC(2052, 3, 1); epoch += 86400000) {
  const date = new Date(epoch);
  calendar.fromGregorian(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
  if (calendar.day === 1) newMoons.push(epoch / 86400000);
}
// Chỉ tháng 11→11 có 13 tháng mới có tháng nhuận. Một tháng không có trung khí
// trong năm thường không phải tháng nhuận (trường hợp đặc biệt tháng 9/2033).
const localDay = (jde) =>
  Math.round(
    (new julian.CalendarGregorian().fromJDE(jde).toDate().getTime() + 7 * 3600000) / 86400000,
  );
const majorTerms = new Set();
const winterMonths = [];
for (let year = 2018; year <= 2051; year++) {
  for (let term = 1; term <= 12; term++)
    majorTerms.add(localDay(calendar.majorSolarTerm(term, year)));
  const winterDay = localDay(calendar.majorSolarTerm(11, year));
  const index = newMoons.findLastIndex((day) => day <= winterDay);
  winterMonths.push({ index, year });
}
const starts = [];
for (let season = 0; season < winterMonths.length - 1; season++) {
  const anchor = winterMonths[season];
  const count = winterMonths[season + 1].index - anchor.index;
  if (count !== 12 && count !== 13) throw new Error(`Invalid lunar season: ${anchor.year}`);
  let leapOffset = -1;
  if (count === 13) {
    leapOffset = Array.from({ length: count - 1 }, (_, index) => index + 1).find((offset) => {
      const start = newMoons[anchor.index + offset];
      const end = newMoons[anchor.index + offset + 1];
      return ![...majorTerms].some((day) => day >= start && day < end);
    });
    if (leapOffset === undefined) throw new Error(`Missing leap month: ${anchor.year}`);
  }
  let month = 11;
  let year = anchor.year;
  for (let offset = 0; offset < count; offset++) {
    const leap = offset === leapOffset;
    if (offset > 0 && !leap) {
      month = (month % 12) + 1;
      if (month === 1) year++;
    }
    starts.push([newMoons[anchor.index + offset], year, month, Number(leap)]);
  }
}
const lastAnchor = winterMonths.at(-1);
starts.push([newMoons[lastAnchor.index], lastAnchor.year, 11, 0]);
const source = `/* Ngay dau thang am lich Viet Nam UTC+7, tinh bang date-chinese 2.2.0 (MIT).\n * Moi hang: [ngay UTC tu 1970-01-01, nam am, thang am, thang nhuan].\n * Tao lai: npm install && npm run generate:lunar. Xem README ve pham vi. */\nconst NhipLunarData = [\n${starts.map((row) => `  [${row.join(', ')}]`).join(',\n')}\n];\nif (typeof module !== 'undefined' && module.exports) module.exports = NhipLunarData;\n`;
await writeFile(new URL('../assets/lunar-data.js', import.meta.url), source);
console.log(`Generated ${starts.length} Vietnamese lunar month starts.`);
