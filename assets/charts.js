const NhipCharts = (() => {
  'use strict';
  const core = NhipCore;
  const namespace = 'http://www.w3.org/2000/svg';
  function svgNode(tag, attributes = {}, content) {
    const node = document.createElementNS(namespace, tag);
    Object.entries(attributes).forEach(([key, value]) => node.setAttribute(key, String(value)));
    if (content !== undefined) node.textContent = content;
    return node;
  }
  function htmlNode(tag, className, content) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (content !== undefined) node.textContent = content;
    return node;
  }
  function spending(chart, breakdown, totalLabel, transactions) {
    const categories = core.categoryTotals(transactions, 'expense');
    const total = categories.reduce((sum, item) => sum + item.amount, 0);
    chart.replaceChildren();
    breakdown.replaceChildren();
    totalLabel.title = core.currency(total);
    totalLabel.classList.toggle('large-amount', total >= 1e8);
    totalLabel.textContent = total >= 1e8 ? core.compactMoney(total).replace('+', '') : core.currency(total);
    chart.setAttribute(
      'aria-label',
      total
        ? `Phân bổ ${core.currency(total)} chi tiêu. ${categories.map((item) => `${item.name}: ${core.currency(item.amount)}`).join('; ')}`
        : 'Chưa có dữ liệu chi tiêu',
    );
    const circumference = 2 * Math.PI * 82;
    chart.append(
      svgNode('circle', {
        cx: 110,
        cy: 110,
        r: 82,
        fill: 'none',
        stroke: 'var(--line)',
        'stroke-width': 23,
      }),
    );
    let offset = 0;
    const singleCategory = categories.length === 1;
    // Chừa chỗ cho các lát rất nhỏ bằng cách trừ phần bù từ lát lớn nhất.
    const lengths = categories.map(({ amount }) => Math.max(2.5, amount / total * circumference));
    if (lengths.length) lengths[0] -= lengths.reduce((sum, value) => sum + value, 0) - circumference;
    categories.forEach((category, index) => {
      const length = lengths[index];
      const percent = category.amount / total * 100;
      const share = percent < 0.05 ? '<0,1%' : percent >= 99.95 && !singleCategory ? '>99,9%'
        : `${percent.toFixed(1).replace('.', ',')}%`;
      const gap = singleCategory ? 0 : Math.min(2.2, length * 0.35);
      const dash = singleCategory ? circumference : Math.max(1.5, length - gap);
      const circle = svgNode('circle', {
        cx: 110,
        cy: 110,
        r: 82,
        fill: 'none',
        stroke: category.color,
        'stroke-width': 23,
        'stroke-dasharray': singleCategory ? `${circumference} 0` : `${dash} ${Math.max(0, circumference - dash)}`,
        'stroke-dashoffset': -offset,
      });
      circle.append(
        svgNode(
          'title',
          {},
          `${category.name}: ${core.currency(category.amount)} (${share})`,
        ),
      );
      chart.append(circle);
      offset += length;
      const row = htmlNode('div', 'category-row');
      const label = htmlNode('div', 'category-label');
      const swatch = htmlNode('i');
      swatch.style.backgroundColor = category.color;
      label.append(swatch, htmlNode('span', '', category.name));
      const values = htmlNode('div');
      values.append(
        htmlNode('strong', '', core.currency(category.amount)),
        htmlNode('small', '', share),
      );
      row.append(label, values);
      breakdown.append(row);
    });
    if (!total) {
      const empty = htmlNode('div', 'empty-state');
      empty.append(
        htmlNode('strong', '', 'Chưa có khoản chi trong kỳ.'),
        htmlNode('p', '', 'Thêm khoản chi đầu tiên để xem tiền của bạn đang đi đâu.'),
      );
      breakdown.append(empty);
    }
  }
  function niceCeiling(value) {
    if (value <= 0) return 0;
    const magnitude = 10 ** Math.floor(Math.log10(value));
    const multiples = [1, 1.2, 1.5, 1.8, 2.4, 3, 3.6, 4.5, 6, 7.5, 9, 10, 12];
    for (const factor of multiples) {
      const candidate = Math.ceil(factor * magnitude / 3) * 3;
      if (candidate >= value) return candidate;
    }
    return Math.ceil(value / 3) * 3;
  }
  function cashflow(container, insight, transactions, year, month) {
    const count = month === null ? 12 : core.daysInMonth(year, month);
    const buckets = Array.from({ length: count }, () => ({ income: 0, expense: 0 }));
    transactions.forEach((transaction) => {
      if (transaction.type === 'transfer') return;
      const date = core.parseDate(transaction.date);
      const index = month === null ? date.month - 1 : date.day - 1;
      buckets[index][transaction.type] += transaction.amount;
    });
    const rawMax = Math.max(0, ...buckets.flatMap((bucket) => [bucket.income, bucket.expense]));
    const hasValues = rawMax > 0;
    const max = hasValues ? niceCeiling(rawMax) : 1;
    const chart = svgNode('svg', {
      viewBox: '0 0 400 175',
      role: 'img',
      'aria-label':
        month === null
          ? `Thu chi từng tháng năm ${year}`
          : `Thu chi từng ngày tháng ${month + 1}, năm ${year}`,
    });
    const chartTitle = hasValues
      ? 'Di chuột lên cột để xem số tiền. Danh sách giao dịch chi tiết ở bên dưới.'
      : 'Chưa có khoản thu hoặc chi trong kỳ này.';
    chart.append(svgNode('title', {}, chartTitle));
    const left = rawMax >= 1e12 ? 96 : 62;
    for (let line = 0; line <= 3; line++) {
      const vertical = 14 + line * 41;
      chart.append(
        svgNode('line', {
          x1: left,
          y1: vertical,
          x2: 398,
          y2: vertical,
          stroke: 'var(--line)',
          'stroke-dasharray': line === 3 ? 'none' : '3 4',
        }),
      );
      if (hasValues || line === 3) {
        const tickValue = hasValues ? Math.round((max * (3 - line)) / 3) : 0;
        chart.append(
          svgNode(
            'text',
            { x: left - 5, y: vertical + 4, fill: 'var(--muted)', 'text-anchor': 'end', 'font-size': 12 },
            core.compactMoney(tickValue).replace('+', ''),
          ),
        );
      }
    }
    const step = (392 - left) / count;
    const barWidth = Math.max(2, Math.min(10, step * 0.3));
    buckets.forEach((bucket, index) => {
      const center = left + (index + 0.5) * step;
      ['income', 'expense'].forEach((type, typeIndex) => {
        const height = bucket[type] > 0 ? Math.max(2.5, (bucket[type] / max) * 123) : 0;
        const bar = svgNode('rect', {
          x: center - barWidth - 0.5 + typeIndex * (barWidth + 1),
          y: 137 - height,
          width: barWidth,
          height,
          rx: 1.5,
          fill: `var(--${type})`,
          opacity: type === 'income' ? 0.85 : 0.65,
        });
        bar.append(
          svgNode(
            'title',
            {},
            `${month === null ? 'Tháng' : 'Ngày'} ${index + 1} — ${type === 'income' ? 'Thu' : 'Chi'}: ${core.currency(bucket[type])}`,
          ),
        );
        chart.append(bar);
      });
      if (
        month === null ||
        index === 0 ||
        index === count - 1 ||
        (index % 7 === 0 && count - 1 - index >= 4)
      )
        chart.append(
          svgNode(
            'text',
            {
              x: center,
              y: 158,
              fill: 'var(--muted)',
              'text-anchor': 'middle',
              'font-size': 12,
            },
            String(index + 1),
          ),
        );
    });
    container.replaceChildren(chart);
    const total = core.totals(transactions);
    insight.textContent = !hasValues
      ? total.count ? 'Kỳ này chỉ có chuyển quỹ. Tổng thu và chi đều bằng 0 ₫.' : 'Chưa có khoản thu hoặc chi trong kỳ này.'
      : total.balance >= 0
        ? `Bạn đang giữ lại ${core.currency(total.balance)} trong kỳ này.`
        : `Chi tiêu đang cao hơn thu nhập ${core.currency(-total.balance)}.`;
  }
  return { spending, cashflow };
})();
