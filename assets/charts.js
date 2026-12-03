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
    let total = 0;
    const byCategory = new Map();
    for (const { type, category, amount } of transactions) {
      if (type !== 'expense') continue;
      total += amount;
      byCategory.set(category, (byCategory.get(category) ?? 0) + amount);
    }
    const categories = core.CATEGORIES.map((category) => ({
      ...category,
      amount: byCategory.get(category.id) ?? 0,
    }))
      .filter((category) => category.amount > 0)
      .sort((first, second) => second.amount - first.amount);
    chart.replaceChildren();
    breakdown.replaceChildren();
    totalLabel.textContent = core.currency(total);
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
    categories.forEach((category) => {
      const length = (category.amount / total) * circumference;
      const circle = svgNode('circle', {
        cx: 110,
        cy: 110,
        r: 82,
        fill: 'none',
        stroke: category.color,
        'stroke-width': 23,
        'stroke-dasharray': `${Math.max(0, length - 2)} ${circumference - Math.max(0, length - 2)}`,
        'stroke-dashoffset': -offset,
      });
      circle.append(
        svgNode(
          'title',
          {},
          `${category.name}: ${core.currency(category.amount)} (${((category.amount / total) * 100).toFixed(1)}%)`,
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
        htmlNode('small', '', `${((category.amount / total) * 100).toFixed(1)}%`),
      );
      row.append(label, values);
      breakdown.append(row);
    });
    if (!total) {
      const empty = htmlNode('div', 'empty-state');
      empty.append(
        htmlNode('strong', '', 'Bức tranh còn để ngỏ.'),
        htmlNode('p', '', 'Thêm khoản chi đầu tiên để xem tiền của bạn đang đi đâu.'),
      );
      breakdown.append(empty);
    }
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
    const max = Math.max(1, ...buckets.flatMap((bucket) => [bucket.income, bucket.expense]));
    const chart = svgNode('svg', {
      viewBox: '0 0 400 175',
      role: 'img',
      'aria-label':
        month === null
          ? `Thu chi từng tháng năm ${year}`
          : `Thu chi từng ngày tháng ${month + 1}, năm ${year}`,
    });
    const chartTitle = transactions.length
      ? 'Di chuột lên cột để xem số tiền; danh sách giao dịch chi tiết ở bên dưới.'
      : 'Chưa có giao dịch trong kỳ này.';
    chart.append(svgNode('title', {}, chartTitle));
    for (let line = 0; line <= 3; line++) {
      const vertical = 12 + line * 42;
      chart.append(
        svgNode('line', {
          x1: 35,
          y1: vertical,
          x2: 399,
          y2: vertical,
          stroke: 'var(--line)',
          'stroke-dasharray': '3 4',
        }),
      );
      chart.append(
        svgNode(
          'text',
          { x: 29, y: vertical + 3, fill: 'var(--muted)', 'text-anchor': 'end', 'font-size': 8 },
          core.compactMoney(Math.round((max * (3 - line)) / 3)).replace('+', ''),
        ),
      );
    }
    const step = 357 / count;
    const barWidth = Math.max(2, Math.min(10, step * 0.3));
    buckets.forEach((bucket, index) => {
      ['income', 'expense'].forEach((type, typeIndex) => {
        const height = (bucket[type] / max) * 126;
        const bar = svgNode('rect', {
          x: 39 + index * step + typeIndex * (barWidth + 1),
          y: 138 - height,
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
              x: 41 + index * step,
              y: 158,
              fill: 'var(--muted)',
              'text-anchor': 'middle',
              'font-size': 8,
            },
            month === null ? `T${index + 1}` : String(index + 1),
          ),
        );
    });
    container.replaceChildren(chart);
    const total = core.totals(transactions);
    insight.textContent = !total.count
      ? 'Bắt đầu với một khoản thu hoặc chi nhỏ hôm nay.'
      : total.balance >= 0
        ? `Bạn đang giữ lại ${core.currency(total.balance)} trong kỳ này.`
        : `Chi tiêu đang cao hơn thu nhập ${core.currency(-total.balance)}.`;
  }
  return { spending, cashflow };
})();
