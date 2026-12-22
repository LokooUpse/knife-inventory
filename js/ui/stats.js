(function (global) {
  'use strict';

  const App = (global.KnifeApp = global.KnifeApp || {});
  const { CHANNELS, CHANNEL_MAP, offsetDaysIso, todayIso } = App.Config;
  const { esc, formatNumber, formatDateShort } = App.Utils;

  let period = '30d'; // '7d' | '30d' | 'month' | 'all'

  function init() {
    const periodEl = document.getElementById('stats-period');
    if (periodEl) {
      periodEl.addEventListener('change', () => {
        period = periodEl.value;
        render();
      });
    }
  }

  function filterByPeriod(journal) {
    if (period === 'all') return journal;
    const today = todayIso();
    let from = '';
    if (period === '7d') {
      from = offsetDaysIso(-6);
    } else if (period === '30d') {
      from = offsetDaysIso(-29);
    } else if (period === 'month') {
      from = today.slice(0, 7) + '-01';
    }
    return journal.filter((j) => j.date >= from);
  }

  function renderDonutChart(entries, totalShipped) {
    const container = document.getElementById('stats-donut');
    const centerNum = document.getElementById('stats-donut-total');
    if (!container) return;

    if (centerNum) centerNum.textContent = formatNumber(totalShipped);

    const size = 180;
    const stroke = 20;
    const r = (size - stroke) / 2;
    const cx = size / 2;
    const cy = size / 2;
    const circ = 2 * Math.PI * r;

    if (totalShipped <= 0) {
      container.innerHTML = `
        <svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" aria-label="Нет данных">
          <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--chart-track)" stroke-width="${stroke}"></circle>
        </svg>
      `;
      return;
    }

    let offset = 0;
    const segments = entries
      .filter(([, count]) => count > 0)
      .map(([chId, count]) => {
        const ratio = count / totalShipped;
        const segLen = Math.max(2, ratio * circ);
        const color = CHANNEL_MAP[chId] ? CHANNEL_MAP[chId].color : '#d49b63';
        const dashArray = `${segLen.toFixed(2)} ${(circ - segLen).toFixed(2)}`;
        const dashOffset = (-offset).toFixed(2);
        offset += segLen;
        return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-dasharray="${dashArray}" stroke-dashoffset="${dashOffset}" transform="rotate(-90 ${cx} ${cy})"><title>${esc(chId)}: ${count} шт. (${Math.round(ratio * 100)}%)</title></circle>`;
      })
      .join('');

    container.innerHTML = `
      <svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" aria-label="Распределение по компаниям">
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--chart-track)" stroke-width="${stroke}"></circle>
        ${segments}
      </svg>
    `;
  }

  function renderDailyChart(rows) {
    const container = document.getElementById('stats-daily-chart');
    if (!container) return;

    if (!rows.length) {
      container.innerHTML =
        '<div class="empty-state">Нет проведённых отправок за выбранный период.</div>';
      return;
    }

    const byDate = new Map();
    rows.forEach((r) => {
      byDate.set(r.date, (byDate.get(r.date) || 0) + r.qty);
    });

    let dates = Array.from(byDate.keys()).sort();
    if (dates.length > 14) {
      dates = dates.slice(-14);
    }

    const values = dates.map((d) => byDate.get(d) || 0);
    const maxVal = Math.max(1, ...values);

    const W = 560;
    const H = 220;
    const padL = 36;
    const padR = 14;
    const padT = 18;
    const padB = 30;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const gridSteps = 4;
    let gridHtml = '';
    for (let i = 0; i <= gridSteps; i++) {
      const y = padT + (plotH / gridSteps) * i;
      const val = Math.round(maxVal * (1 - i / gridSteps));
      gridHtml += `
        <line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="var(--chart-grid)" stroke-width="1"></line>
        <text x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="var(--muted)" font-size="10">${val}</text>
      `;
    }

    const slotW = plotW / dates.length;
    const barW = Math.min(34, Math.max(10, slotW * 0.56));

    const barsHtml = dates
      .map((date, idx) => {
        const val = values[idx];
        const barH = Math.max(2, (val / maxVal) * plotH);
        const x = padL + idx * slotW + (slotW - barW) / 2;
        const y = padT + plotH - barH;
        const cx = x + barW / 2;
        const showLabel = dates.length <= 10 || idx % 2 === 0 || idx === dates.length - 1;

        return `
          <g>
            <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}" rx="4" fill="var(--accent)">
              <title>${esc(formatDateShort(date))}: ${val} шт.</title>
            </rect>
            <text x="${cx.toFixed(1)}" y="${(y - 5).toFixed(1)}" text-anchor="middle" fill="var(--ink-secondary)" font-size="10" font-weight="600">${val}</text>
            ${
              showLabel
                ? `<text x="${cx.toFixed(1)}" y="${H - 10}" text-anchor="middle" fill="var(--muted)" font-size="10">${esc(formatDateShort(date))}</text>`
                : ''
            }
          </g>
        `;
      })
      .join('');

    container.innerHTML = `
      <svg class="daily-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" aria-label="Динамика отправок по дням">
        ${gridHtml}
        ${barsHtml}
      </svg>
    `;
  }

  function render() {
    const st = App.State.getState();
    const rows = filterByPeriod(st.journal);

    const totalShipped = rows.reduce((s, r) => s + r.qty, 0);
    const byChannel = new Map();
    CHANNELS.forEach((ch) => byChannel.set(ch.id, 0));
    rows.forEach((r) => {
      byChannel.set(r.channel, (byChannel.get(r.channel) || 0) + r.qty);
    });

    const channelEntries = Array.from(byChannel.entries()).sort((a, b) => b[1] - a[1]);
    const activeChannels = channelEntries.filter(([, v]) => v > 0).length;

    const byModel = new Map();
    rows.forEach((r) => {
      const key = r.knifeId || r.knifeName;
      const cur = byModel.get(key) || { knifeId: r.knifeId, name: r.knifeName, qty: 0 };
      cur.qty += r.qty;
      byModel.set(key, cur);
    });
    const sortedModels = Array.from(byModel.values()).sort((a, b) => b.qty - a.qty);
    const topModel = sortedModels[0] || null;

    const kpiUnits = document.getElementById('st-kpi-units');
    const kpiOrders = document.getElementById('st-kpi-orders');
    const kpiChannels = document.getElementById('st-kpi-channels');
    const kpiLeader = document.getElementById('st-kpi-leader');
    const kpiLeaderSub = document.getElementById('st-kpi-leader-sub');

    if (kpiUnits) kpiUnits.textContent = formatNumber(totalShipped);
    if (kpiOrders) kpiOrders.textContent = formatNumber(rows.length);
    if (kpiChannels) kpiChannels.textContent = `${activeChannels} из ${CHANNELS.length}`;
    if (kpiLeader) kpiLeader.textContent = topModel ? topModel.name : '—';
    if (kpiLeaderSub) {
      kpiLeaderSub.textContent = topModel ? `${formatNumber(topModel.qty)} шт. за период` : 'Нет отправок';
    }

    renderDonutChart(channelEntries, totalShipped);

    const legendBox = document.getElementById('stats-channel-legend');
    if (legendBox) {
      const maxCh = Math.max(1, ...channelEntries.map((e) => e[1]));
      legendBox.innerHTML = channelEntries
        .map(([chId, count]) => {
          const pct = totalShipped > 0 ? Math.round((count / totalShipped) * 100) : 0;
          const barPct = count > 0 ? Math.max(4, Math.round((count / maxCh) * 100)) : 0;
          const color = CHANNEL_MAP[chId] ? CHANNEL_MAP[chId].color : 'var(--accent)';
          return `
            <div class="legend-item">
              <div class="legend-top">
                <span class="legend-name">
                  <span class="legend-dot" style="background:${color}"></span>
                  ${esc(chId)}
                </span>
                <span class="legend-val"><strong>${formatNumber(count)}</strong>${pct}%</span>
              </div>
              <div class="mini-track">
                <div class="mini-fill" style="width:${barPct}%;background:${color}"></div>
              </div>
            </div>
          `;
        })
        .join('');
    }

    renderDailyChart(rows);

    const topBody = document.getElementById('stats-top-tbody');
    if (topBody) {
      const topList = sortedModels.slice(0, 15);
      if (!topList.length) {
        topBody.innerHTML =
          '<tr><td colspan="5" class="empty-state">Нет данных за выбранный период.</td></tr>';
      } else {
        const maxM = Math.max(1, topList[0].qty);
        topBody.innerHTML = topList
          .map((item, idx) => {
            const knife = App.State.getKnifeById(item.knifeId);
            const stock = knife ? formatNumber(knife.stock) : '—';
            const sharePct = totalShipped > 0 ? Math.round((item.qty / totalShipped) * 100) : 0;
            const barW = Math.max(4, Math.round((item.qty / maxM) * 100));
            return `
              <tr>
                <td class="rank-num">${idx + 1}</td>
                <td class="col-name">${esc(item.name)}</td>
                <td>
                  <div class="share-cell">
                    <div class="mini-track"><div class="mini-fill" style="width:${barW}%;background:var(--accent)"></div></div>
                    <span style="font-size:12px;color:var(--muted);min-width:34px;text-align:right">${sharePct}%</span>
                  </div>
                </td>
                <td><strong>${formatNumber(item.qty)}</strong></td>
                <td>${stock}</td>
              </tr>
            `;
          })
          .join('');
      }
    }
  }

  App.StatsUI = { init, render };
})(window);
