import { logger } from './logger';
import { getAnnualExpenseComposition, getQuarterlyManagementDre } from './statistics';
/**
 * Relatórios PDF do Contabilidade-PJ.
 *
 * O gerador é independente de window.print() e não adiciona dependências ao
 * projeto. Os gráficos são desenhados no próprio PDF, usando os mesmos dados
 * exibidos nos gráficos do aplicativo.
 */

const MONTHS = [
  "Janeiro","Fevereiro","Marco","Abril","Maio","Junho",
  "Julho","Agosto","Setembro","Outubro","Novembro","Dezembro"
];
const SHORT_MONTHS = ["Jan","Fev","Mar","Abr","Mai","Jun","Jul","Ago","Set","Out","Nov","Dez"];

const money = (v) => new Intl.NumberFormat("pt-BR", {
  style: "currency", currency: "BRL"
}).format(Number(v) || 0);
const percent = (v) => `${(Number(v) || 0).toFixed(1)}%`;

const COLORS = {
  navy: [0.102, 0.188, 0.333],
  navyMid: [0.102, 0.188, 0.333],
  gold: [0.784, 0.663, 0.431],
  red: [0.753, 0.224, 0.169],
  green: [0.180, 0.490, 0.196],
  purple: [0.557, 0.267, 0.678],
  muted: [0.545, 0.498, 0.447],
  grid: [0.91, 0.89, 0.85],
  text: [0.10, 0.10, 0.10],
  white: [1, 1, 1],
};

function ascii(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/×/g, "x")
    .replace(/·/g, "-")
    .replace(/[–—]/g, "-")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[^\x20-\x7E]/g, "");
}

function pdfEscape(value) {
  return ascii(value).replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function wrap(text, max = 88) {
  const words = ascii(text).split(/\s+/);
  const lines = [];
  let line = "";
  for (const word of words) {
    if (!word) continue;
    if ((line + " " + word).trim().length > max && line) {
      lines.push(line);
      line = word;
    } else {
      line = (line + " " + word).trim();
    }
  }
  if (line) lines.push(line);
  return lines;
}

function fmtShort(value) {
  const n = Number(value) || 0;
  if (Math.abs(n) >= 1000000) return `R$${(n / 1000000).toFixed(1)}M`;
  if (Math.abs(n) >= 1000) return `R$${(n / 1000).toFixed(1)}k`;
  return `R$${n.toFixed(0)}`;
}

function rgb([r, g, b]) { return `${r} ${g} ${b}`; }
function setFill(color) { return `${rgb(color)} rg`; }
function setStroke(color) { return `${rgb(color)} RG`; }
function rect(x, y, w, h, fill = null, stroke = null, width = 1) {
  const out = [];
  if (fill) out.push(setFill(fill));
  if (stroke) out.push(setStroke(stroke), `${width} w`);
  out.push(`${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re`);
  out.push(fill && stroke ? "B" : fill ? "f" : "S");
  return out.join("\n");
}
function line(x1, y1, x2, y2, color = COLORS.grid, width = 1) {
  return `${setStroke(color)}\n${width} w\n${x1.toFixed(2)} ${y1.toFixed(2)} m\n${x2.toFixed(2)} ${y2.toFixed(2)} l\nS`;
}
function text(x, y, value, size = 9, color = COLORS.text, bold = false) {
  return `${setFill(color)}\nBT\n/${bold ? "F2" : "F1"} ${size} Tf\n${x.toFixed(2)} ${y.toFixed(2)} Td\n(${pdfEscape(value)}) Tj\nET`;
}

function circleArcSegment(cx, cy, r, start, end) {
  const delta = end - start;
  const c = 4 / 3 * Math.tan(delta / 4);
  const x0 = cx + r * Math.cos(start);
  const y0 = cy + r * Math.sin(start);
  const x3 = cx + r * Math.cos(end);
  const y3 = cy + r * Math.sin(end);
  const x1 = x0 - c * r * Math.sin(start);
  const y1 = y0 + c * r * Math.cos(start);
  const x2 = x3 + c * r * Math.sin(end);
  const y2 = y3 - c * r * Math.cos(end);
  return { x0, y0, x1, y1, x2, y2, x3, y3 };
}

function pieSlice(cx, cy, r, start, end, color) {
  const total = end - start;
  const segments = Math.max(1, Math.ceil(Math.abs(total) / (Math.PI / 2)));
  const step = total / segments;
  const first = circleArcSegment(cx, cy, r, start, start + step);
  const commands = [
    setFill(color),
    `${cx.toFixed(2)} ${cy.toFixed(2)} m`,
    `${first.x0.toFixed(2)} ${first.y0.toFixed(2)} l`,
  ];
  for (let i = 0; i < segments; i += 1) {
    const a0 = start + step * i;
    const a1 = start + step * (i + 1);
    const p = circleArcSegment(cx, cy, r, a0, a1);
    commands.push(`${p.x1.toFixed(2)} ${p.y1.toFixed(2)} ${p.x2.toFixed(2)} ${p.y2.toFixed(2)} ${p.x3.toFixed(2)} ${p.y3.toFixed(2)} c`);
  }
  commands.push(`${cx.toFixed(2)} ${cy.toFixed(2)} l`, "f");
  return commands.join("\n");
}

function movingAverage(rows, key) {
  const values = [];
  return rows.map((row) => {
    values.push(Number(row?.[key]) || 0);
    const last = values.slice(-3);
    return { ...row, mediaMovel: last.reduce((s, v) => s + v, 0) / last.length };
  });
}

function circle(commands, cx, cy, r, fill = COLORS.white) {
  const k = 0.5522847498 * r;
  commands.push([
    setFill(fill),
    (cx + r).toFixed(2) + " " + cy.toFixed(2) + " m",
    (cx + r).toFixed(2) + " " + (cy + k).toFixed(2) + " " + (cx + k).toFixed(2) + " " + (cy + r).toFixed(2) + " " + cx.toFixed(2) + " " + (cy + r).toFixed(2) + " c",
    (cx - k).toFixed(2) + " " + (cy + r).toFixed(2) + " " + (cx - r).toFixed(2) + " " + (cy + k).toFixed(2) + " " + (cx - r).toFixed(2) + " " + cy.toFixed(2) + " c",
    (cx - r).toFixed(2) + " " + (cy - k).toFixed(2) + " " + (cx - k).toFixed(2) + " " + (cy - r).toFixed(2) + " " + cx.toFixed(2) + " " + (cy - r).toFixed(2) + " c",
    (cx + k).toFixed(2) + " " + (cy - r).toFixed(2) + " " + (cx + r).toFixed(2) + " " + (cy - k).toFixed(2) + " " + (cx + r).toFixed(2) + " " + cy.toFixed(2) + " c",
    "f",
  ].join("\n"));
}

function clipText(value, max = 42) {
  const normalized = ascii(value || "Nao informado");
  return normalized.length > max ? normalized.slice(0, Math.max(0, max - 3)) + "..." : normalized;
}

function barChart(commands, x, y, w, h, rows, key, title, color, formatter = fmtShort, options = {}) {
  const filtered = Array.isArray(rows) ? rows.filter(r => r?.ativo !== false) : [];
  commands.push(text(x, y + h - 15, title, 10, COLORS.text, true));
  if (!filtered.length) {
    commands.push(text(x + 8, y + h / 2, "Sem dados no periodo", 9, COLORS.muted));
    return;
  }

  const values = filtered.map(row => Number(row?.[key]) || 0);
  const moving = movingAverage(filtered, key).map(row => Number(row.mediaMovel) || 0);
  const minValue = Math.min(0, ...values, ...moving);
  const maxValue = Math.max(0, ...values, ...moving);
  const range = Math.max(1, maxValue - minValue);
  const chartX = x + 48;
  const chartY = y + 48;
  const chartW = w - 58;
  const chartH = h - 92;
  const scale = chartH / range;
  const zeroY = chartY + (0 - minValue) * scale;
  const slot = chartW / filtered.length;
  const barW = Math.max(5, Math.min(24, slot * 0.56));

  for (let i = 0; i <= 4; i += 1) {
    const value = minValue + (range * i) / 4;
    const gy = chartY + (value - minValue) * scale;
    commands.push(line(chartX, gy, chartX + chartW, gy, COLORS.grid, 0.55));
    commands.push(text(x + 1, gy - 2, formatter(value), 6.4, COLORS.muted));
  }
  commands.push(line(chartX, chartY, chartX, chartY + chartH, COLORS.muted, 0.65));
  commands.push(line(chartX, zeroY, chartX + chartW, zeroY, COLORS.muted, 0.8));

  filtered.forEach((row, i) => {
    const value = values[i];
    const valueY = chartY + (value - minValue) * scale;
    const bx = chartX + slot * i + (slot - barW) / 2;
    const by = Math.min(zeroY, valueY);
    const bh = Math.max(0.8, Math.abs(valueY - zeroY));
    const fill = options.highlight === "best" && row.isMelhor
      ? COLORS.green
      : options.highlight === "worst" && row.isPior
        ? COLORS.red
        : color;
    commands.push(rect(bx, by, barW, bh, fill));
    const label = row.mesLabel || SHORT_MONTHS[row.mesIndex ?? i] || "";
    commands.push(text(chartX + slot * i + Math.max(0, slot / 2 - 9), chartY - 14, label, 6.7, COLORS.muted, true));
    // Exibe valores em todos os meses do relatório anual sem comprimir
    // excessivamente os rótulos. A posição é centralizada no espaço de cada barra.
    if (filtered.length <= 12 && value !== 0) {
      const valueLabel = formatter(value);
      const labelSize = filtered.length <= 6 ? 6.2 : 5.4;
      const labelWidth = ascii(valueLabel).length * labelSize * 0.52;
      const labelCenter = chartX + slot * i + slot / 2;
      const labelX = Math.max(
        chartX,
        Math.min(chartX + chartW - labelWidth, labelCenter - labelWidth / 2)
      );
      const rawLabelY = value >= 0 ? valueY + 5 : valueY - 9;
      const labelY = Math.max(
        chartY + 2,
        Math.min(chartY + chartH - 1, rawLabelY)
      );
      commands.push(text(labelX, labelY, valueLabel, labelSize, COLORS.text, true));
    }
  });

  if (options.showMovingAverage !== false && moving.length > 1) {
    for (let i = 1; i < moving.length; i += 1) {
      const x1 = chartX + slot * (i - 1) + slot / 2;
      const x2 = chartX + slot * i + slot / 2;
      const y1 = chartY + (moving[i - 1] - minValue) * scale;
      const y2 = chartY + (moving[i] - minValue) * scale;
      commands.push(line(x1, y1, x2, y2, COLORS.muted, 1.5));
      commands.push(rect(x2 - 1.8, y2 - 1.8, 3.6, 3.6, COLORS.muted));
    }
    commands.push(line(x + 50, y + 13, x + 72, y + 13, COLORS.muted, 1.4));
    commands.push(text(x + 78, y + 11, "Media movel de 3 meses", 6.8, COLORS.muted));
    commands.push(rect(x + 235, y + 9, 7, 7, color));
    commands.push(text(x + 247, y + 11, "Valor mensal", 6.8, COLORS.muted));
  }
}

function pieChart(commands, x, y, w, h, data, title) {
  commands.push(text(x, y + h - 15, title, 10, COLORS.text, true));
  const valid = (Array.isArray(data) ? data : []).filter(item => Number(item.value) > 0);
  const total = valid.reduce((sum, item) => sum + Number(item.value || 0), 0);
  if (!total) {
    commands.push(text(x + 8, y + h / 2, "Sem dados no periodo", 9, COLORS.muted));
    return;
  }

  const cx = x + w * 0.29;
  const cy = y + h * 0.45;
  const radius = Math.min(w * 0.25, h * 0.38);
  let angle = Math.PI / 2;
  valid.forEach(item => {
    const value = Number(item.value) || 0;
    const next = angle - (value / total) * Math.PI * 2;
    commands.push(pieSlice(cx, cy, radius, next, angle, item.color || COLORS.navyMid));
    angle = next;
  });
  circle(commands, cx, cy, radius * 0.58, COLORS.white);
  commands.push(text(cx - 24, cy + 2, fmtShort(total), 8.5, COLORS.navyMid, true));
  commands.push(text(cx - 16, cy - 11, "TOTAL", 5.7, COLORS.muted, true));

  let ly = y + h - 42;
  const legendX = x + w * 0.56;
  valid.forEach(item => {
    const value = Number(item.value) || 0;
    commands.push(rect(legendX, ly - 2, 7, 7, item.color || COLORS.navyMid));
    commands.push(text(legendX + 12, ly + 1, clipText(item.name, 22), 7.2, COLORS.text, true));
    commands.push(text(legendX + 12, ly - 10, percent((value / total) * 100) + "  " + money(value), 6.7, COLORS.muted));
    ly -= 36;
  });
}

function horizontalBars(commands, x, y, w, h, items, title) {
  commands.push(text(x, y + h - 15, title, 10, COLORS.text, true));
  const valid = (items || []).filter(item => Number(item.value || 0) > 0).slice(0, 9);
  if (!valid.length) {
    commands.push(text(x + 8, y + h / 2, "Sem dados no periodo", 9, COLORS.muted));
    return;
  }

  const max = Math.max(1, ...valid.map(item => Number(item.value || 0)));
  const labelW = Math.min(176, w * 0.35);
  const valueW = 78;
  const barX = x + labelW;
  const barW = Math.max(40, w - labelW - valueW - 10);
  const rowH = Math.min(22, (h - 34) / valid.length);
  valid.forEach((item, i) => {
    const yy = y + h - 34 - (i + 1) * rowH;
    const value = Number(item.value || 0);
    const width = barW * value / max;
    commands.push(text(x, yy + 5, clipText(item.label, 30), 7, COLORS.text));
    commands.push(rect(barX, yy + 2, barW, 7, [0.94, 0.94, 0.94]));
    commands.push(rect(barX, yy + 2, Math.max(1.5, width), 7, item.color || COLORS.navyMid));
    commands.push(text(barX + barW + 5, yy + 3, money(value), 7, COLORS.text, true));
  });
}

function paginateClinicGroups(groups, maxClinicsPerPage = 12) {
  const pages = [];
  let current = [];
  let clinicCount = 0;

  for (const group of Array.isArray(groups) ? groups : []) {
    const items = Array.isArray(group?.items) ? group.items : [];
    let offset = 0;

    while (offset < items.length) {
      if (clinicCount >= maxClinicsPerPage) {
        pages.push(current);
        current = [];
        clinicCount = 0;
      }

      const available = maxClinicsPerPage - clinicCount;
      const chunk = items.slice(offset, offset + available);
      current.push({
        ...group,
        label: offset > 0 ? group.label + " (continua)" : group.label,
        items: chunk,
      });
      offset += chunk.length;
      clinicCount += chunk.length;
    }
  }

  if (current.length) pages.push(current);
  return pages.length ? pages : [[]];
}

function clinicChart(commands, x, y, w, h, groups, title, totalRevenue) {
  commands.push(text(x, y + h - 15, title, 10, COLORS.text, true));
  commands.push(text(x, y + h - 29, "Receita total do mes: " + money(totalRevenue), 6.5, COLORS.muted));

  const validGroups = (Array.isArray(groups) ? groups : []).filter(group => group?.items?.length);
  if (!validGroups.length) {
    commands.push(text(x + 8, y + h / 2, "Nenhuma receita cadastrada neste mes.", 8.5, COLORS.muted));
    return;
  }

  const clinicCount = validGroups.reduce((sum, group) => sum + group.items.length, 0);
  const rowCount = clinicCount + validGroups.length;
  const rowHeight = Math.min(14, Math.max(9.5, (h - 54) / Math.max(1, rowCount)));
  const labelWidth = Math.min(158, w * 0.32);
  const valueWidth = 116;
  const barX = x + labelWidth;
  const barWidth = Math.max(40, w - labelWidth - valueWidth - 12);
  let cursor = y + h - 44;

  validGroups.forEach(group => {
    cursor -= rowHeight;
    commands.push(rect(x, cursor - 2, w, rowHeight, [0.96, 0.96, 0.95]));
    commands.push(text(x + 4, cursor + Math.max(2, rowHeight * 0.25), group.label, 7.1, group.color || COLORS.navyMid, true));
    commands.push(text(x + w - 82, cursor + Math.max(2, rowHeight * 0.25), money(group.total), 6.8, COLORS.text, true));

    group.items.forEach(item => {
      cursor -= rowHeight;
      const share = Number(totalRevenue) > 0 ? Number(item.value || 0) / Number(totalRevenue) : 0;
      const barY = cursor + rowHeight * 0.5 - 2.2;
      commands.push(text(x + 9, cursor + Math.max(2, rowHeight * 0.25), clipText(item.label, 28), 6.5, COLORS.text));
      commands.push(rect(barX, barY, barWidth, 4.4, [0.94, 0.94, 0.94]));
      commands.push(rect(barX, barY, Math.max(0.8, barWidth * Math.min(1, Math.max(0, share))), 4.4, group.color || COLORS.navyMid));
      commands.push(text(
        barX + barWidth + 5,
        cursor + Math.max(2, rowHeight * 0.25),
        clipText(money(item.value) + " (" + percent(share * 100) + ")", 34),
        6.1,
        COLORS.text,
      ));
    });
  });
}

function comboChart(commands, x, y, w, h, rows) {
  const active = (rows || []).filter(r => r?.ativo !== false);
  commands.push(text(x, y + h - 15, "Receita x Despesa x Resultado", 10, COLORS.text, true));
  if (!active.length) {
    commands.push(text(x + 8, y + h / 2, "Sem dados no periodo", 9, COLORS.muted));
    return;
  }

  const keys = ["receita", "despesa", "lucro"];
  const colors = [COLORS.navyMid, COLORS.red, COLORS.green];
  const values = active.flatMap(row => keys.map(key => Number(row[key]) || 0));
  const moving = keys.map(key => movingAverage(active, key).map(row => Number(row.mediaMovel) || 0));
  const minValue = Math.min(0, ...values, ...moving.flat());
  const maxValue = Math.max(0, ...values, ...moving.flat());
  const range = Math.max(1, maxValue - minValue);
  const chartX = x + 48;
  const chartY = y + 48;
  const chartW = w - 58;
  const chartH = h - 95;
  const scale = chartH / range;
  const zeroY = chartY + (0 - minValue) * scale;
  const slot = chartW / active.length;
  const barW = Math.max(2.5, Math.min(9, slot * 0.19));

  for (let i = 0; i <= 4; i += 1) {
    const value = minValue + (range * i) / 4;
    const gy = chartY + (value - minValue) * scale;
    commands.push(line(chartX, gy, chartX + chartW, gy, COLORS.grid, 0.55));
    commands.push(text(x + 1, gy - 2, fmtShort(value), 6.4, COLORS.muted));
  }
  commands.push(line(chartX, zeroY, chartX + chartW, zeroY, COLORS.muted, 0.8));

  active.forEach((row, i) => {
    keys.forEach((key, j) => {
      const value = Number(row[key]) || 0;
      const valueY = chartY + (value - minValue) * scale;
      const bx = chartX + slot * i + slot / 2 + (j - 1) * (barW + 1) - barW / 2;
      commands.push(rect(bx, Math.min(zeroY, valueY), barW, Math.max(0.8, Math.abs(valueY - zeroY)), colors[j]));
    });
    const label = row.mesLabel || SHORT_MONTHS[row.mesIndex ?? i] || "";
    commands.push(text(chartX + slot * i + Math.max(0, slot / 2 - 9), chartY - 14, label, 6.7, COLORS.muted, true));
  });

  keys.forEach((key, j) => {
    for (let i = 1; i < moving[j].length; i += 1) {
      const x1 = chartX + slot * (i - 1) + slot / 2;
      const x2 = chartX + slot * i + slot / 2;
      const y1 = chartY + (moving[j][i - 1] - minValue) * scale;
      const y2 = chartY + (moving[j][i] - minValue) * scale;
      commands.push(line(x1, y1, x2, y2, colors[j], 1.15));
      commands.push(rect(x2 - 1.5, y2 - 1.5, 3, 3, colors[j]));
    }
  });

  const legendY = y + 12;
  const legend = [
    ["Receita", colors[0], x + 55],
    ["Despesa", colors[1], x + 175],
    ["Resultado", colors[2], x + 295],
    ["Linhas: media movel (3 meses)", COLORS.muted, x + 390],
  ];
  legend.forEach(([label, color, lx]) => {
    commands.push(rect(lx, legendY - 1, 7, 7, color));
    commands.push(text(lx + 11, legendY, label, 6.6, COLORS.muted));
  });
}


function drawQuarterlyManagementTable(commands, rows) {
  const dre = getQuarterlyManagementDre(rows);
  const periods = dre.periods;
  const tableRows = dre.rows;
  const x = 42;
  const tableWidth = 511;
  const labelWidth = 220;
  const valueWidth = (tableWidth - labelWidth) / 5;
  const headerTop = 696;
  const headerHeight = 23;
  const rowHeight = Math.max(10.5, Math.min(17.5, 505 / Math.max(tableRows.length, 1)));
  let cursor = headerTop - headerHeight;

  commands.push(text(x, 711, "DRE GERENCIAL TRIMESTRAL", 10, COLORS.navy, true));
  commands.push(text(x + 205, 711, "Valores por competencia - jan a dez", 7, COLORS.muted));
  commands.push(rect(x, cursor, tableWidth, headerHeight, COLORS.navyMid, COLORS.navyMid, 0.6));
  commands.push(text(x + 6, cursor + 8, "INDICADOR", 6.3, COLORS.white, true));

  periods.forEach((period, index) => {
    const left = x + labelWidth + index * valueWidth;
    const estimatedWidth = ascii(period.label).length * 5.4 * 0.52;
    commands.push(text(
      left + Math.max(2, (valueWidth - estimatedWidth) / 2),
      cursor + 8,
      period.label,
      5.4,
      COLORS.white,
      true
    ));
    if (index > 0) commands.push(line(left, cursor, left, cursor + headerHeight, [0.55, 0.61, 0.69], 0.45));
  });

  cursor -= 0.5;
  tableRows.forEach((row, rowIndex) => {
    const bottom = cursor - rowHeight;
    const fill = row.section
      ? [0.91, 0.92, 0.94]
      : row.kind === "total"
        ? [0.91, 0.94, 0.97]
        : row.kind === "subtotal"
          ? [0.97, 0.97, 0.95]
          : rowIndex % 2 === 0
            ? COLORS.white
            : [0.992, 0.991, 0.985];
    commands.push(rect(x, bottom, tableWidth, rowHeight, fill, COLORS.grid, 0.35));

    if (row.section) {
      commands.push(text(x + 6, bottom + Math.max(3, rowHeight * 0.31), clipText(row.label, 92), 6.2, COLORS.navy, true));
    } else {
      const labelSize = row.kind === "total" ? 6.5 : 6.1;
      commands.push(text(
        x + 6,
        bottom + Math.max(3, rowHeight * 0.31),
        clipText(row.label, 58),
        labelSize,
        row.unavailable ? COLORS.muted : row.kind === "total" ? COLORS.navy : COLORS.text,
        row.kind === "total" || row.kind === "subtotal"
      ));

      periods.forEach((period, index) => {
        const left = x + labelWidth + index * valueWidth;
        const right = left + valueWidth - 4;
        const cellValue = row.unavailable ? "N/D" : money(row.values[index]);
        const fontSize = row.unavailable ? 5.8 : 5.15;
        const estimatedWidth = ascii(cellValue).length * fontSize * 0.52;
        const color = row.unavailable
          ? COLORS.muted
          : row.kind === "total"
            ? COLORS.navy
            : COLORS.text;
        commands.push(text(
          Math.max(left + 2, right - estimatedWidth),
          bottom + Math.max(3, rowHeight * 0.31),
          cellValue,
          fontSize,
          color,
          row.kind === "total" || row.kind === "subtotal"
        ));
      });
    }

    for (let index = 0; index <= 5; index += 1) {
      const verticalX = index === 0
        ? x
        : index === 1
          ? x + labelWidth
          : x + labelWidth + (index - 1) * valueWidth;
      commands.push(line(verticalX, bottom, verticalX, cursor, COLORS.grid, 0.35));
    }
    cursor = bottom;
  });

  const notes = [
    "* Resultado gerencial = receita bruta - DAS calculado por competencia - custos/despesas registrados por categoria - pro-labore.",
    "Pro-labore e despesa: usa-se o lancamento identificado como pro-labore; sem esse lancamento, usa-se o mapa mensal. O valor entra uma unica vez.",
    "DAS identificado nos lancamentos e retirado das categorias; o DAS calculado aparece uma vez. O calculo por competencia nao comprova pagamento.",
    "INSS e IRRF PF sao informativos e nao sao abatidos novamente; distribuicao de lucros nao e despesa.",
    "As categorias seguem os lancamentos cadastrados. Sem separacao entre custos diretos, despesas administrativas e financeiras, o resultado e gerencial; lucro bruto, EBITDA, EBIT e lucro contabil ficam N/D.",
  ];
  let noteY = cursor - 12;
  notes.flatMap(note => wrap(note, 145)).forEach(note => {
    commands.push(text(x, noteY, note, 5.8, COLORS.muted));
    noteY -= 8.5;
  });
}

let activeReportContext = {
  empresa: {},
  socios: [],
  logoAsset: null,
  pageNumber: 1,
  totalPages: 1,
  identityRendered: false,
};

function jpegDimensions(bytes) {
  if (!bytes || bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  const sofMarkers = new Set([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf]);
  let offset = 2;
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) { offset += 1; continue; }
    while (offset < bytes.length && bytes[offset] === 0xff) offset += 1;
    const marker = bytes[offset++];
    if (marker === 0xd9 || marker === 0xda) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 1 >= bytes.length) break;
    const segmentLength = (bytes[offset] << 8) | bytes[offset + 1];
    if (segmentLength < 2 || offset + segmentLength > bytes.length) break;
    if (sofMarkers.has(marker) && segmentLength >= 8) {
      return {
        height: (bytes[offset + 3] << 8) | bytes[offset + 4],
        width: (bytes[offset + 5] << 8) | bytes[offset + 6],
        components: bytes[offset + 7],
      };
    }
    offset += segmentLength;
  }
  return null;
}

let logoAssetPromise = null;
async function getLogoAsset() {
  if (!logoAssetPromise) {
    logoAssetPromise = (async () => {
      try {
        if (typeof fetch !== "function") return null;
        const response = await fetch("/assets/logo-horizontal.jpeg", { cache: "force-cache" });
        if (!response.ok) return null;
        const bytes = new Uint8Array(await response.arrayBuffer());
        const dimensions = jpegDimensions(bytes);
        if (!dimensions || !dimensions.width || !dimensions.height || ![1,3,4].includes(dimensions.components)) return null;
        return { bytes, ...dimensions };
      } catch {
        return null;
      }
    })();
  }
  const result = await logoAssetPromise;
  if (!result) logoAssetPromise = null;
  return result;
}

function makePdf(pageBuilders, logoAsset = null, empresa = {}, socios = []) {
  const objects = [];
  const add = (body) => { objects.push(body); return objects.length; };
  const catalog = add("");
  const pagesObj = add("");
  const font = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  const boldFont = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>");
  let logoObject = null;

  if (logoAsset) {
    const hex = Array.from(logoAsset.bytes, byte => byte.toString(16).padStart(2, "0")).join("");
    const colorSpace = logoAsset.components === 1 ? "/DeviceGray" : logoAsset.components === 4 ? "/DeviceCMYK" : "/DeviceRGB";
    const decode = logoAsset.components === 4 ? " /Decode [1 0 1 0 1 0 1 0]" : "";
    const imageStream = "<< /Type /XObject /Subtype /Image /Width " + logoAsset.width
      + " /Height " + logoAsset.height + " /ColorSpace " + colorSpace
      + " /BitsPerComponent 8 /Filter [/ASCIIHexDecode /DCTDecode]" + decode
      + " /Length " + (hex.length + 1) + " >>\nstream\n" + hex + ">\nendstream";
    logoObject = add(imageStream);
  }

  const pageRefs = [];
  for (let index = 0; index < pageBuilders.length; index += 1) {
    activeReportContext = {
      empresa: empresa || {},
      socios: Array.isArray(socios) ? socios : [],
      logoAsset,
      pageNumber: index + 1,
      totalPages: pageBuilders.length,
      identityRendered: false,
    };
    const commands = pageBuilders[index]();
    const stream = commands.join("\n");
    const content = add("<< /Length " + stream.length + " >>\nstream\n" + stream + "\nendstream");
    const xObjectResources = logoObject ? "/XObject << /Logo " + logoObject + " 0 R >>" : "";
    const page = add("<< /Type /Page /Parent " + pagesObj + " 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 "
      + font + " 0 R /F2 " + boldFont + " 0 R >> " + xObjectResources + " >> /Contents " + content + " 0 R >>");
    pageRefs.push(page);
  }

  objects[catalog - 1] = "<< /Type /Catalog /Pages " + pagesObj + " 0 R >>";
  objects[pagesObj - 1] = "<< /Type /Pages /Kids [" + pageRefs.map(n => n + " 0 R").join(" ") + "] /Count " + pageRefs.length + " >>";

  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((obj, index) => {
    offsets[index + 1] = pdf.length;
    pdf += (index + 1) + " 0 obj\n" + obj + "\nendobj\n";
  });
  const xref = pdf.length;
  pdf += "xref\n0 " + (objects.length + 1) + "\n";
  pdf += "0000000000 65535 f \n";
  for (let i = 1; i <= objects.length; i += 1) pdf += String(offsets[i]).padStart(10, "0") + " 00000 n \n";
  pdf += "trailer\n<< /Size " + (objects.length + 1) + " /Root " + catalog + " 0 R >>\nstartxref\n" + xref + "\n%%EOF";
  return new Blob([pdf], { type: "application/pdf" });
}

function companyDisplayValue(value) {
  const normalized = String(value ?? "").trim();
  return normalized || "Nao informado";
}

function formatDisplayDate(value) {
  const match = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return match ? match[3] + "/" + match[2] + "/" + match[1] : companyDisplayValue(value);
}

function formatDisplayCpf(value) {
  const digits = String(value || "").replace(/\D/g, "");
  return digits.length === 11
    ? digits.slice(0,3) + "." + digits.slice(3,6) + "." + digits.slice(6,9) + "-" + digits.slice(9)
    : companyDisplayValue(value);
}

function reportHeader(commands, title, subtitle) {
  const empresa = activeReportContext.empresa || {};
  const logoAsset = activeReportContext.logoAsset;
  const legalName = companyDisplayValue(empresa.razaoSocial || "Contabilidade PJ");
  const cnpj = companyDisplayValue(empresa.cnpj);
  const municipal = companyDisplayValue(empresa.inscricaoMunicipal);
  const opening = formatDisplayDate(empresa.dataAbertura);
  const address = clipText(empresa.endereco, 95);
  const cep = companyDisplayValue(empresa.cep);
  const email = clipText(empresa.email, 54);
  const phone = companyDisplayValue(empresa.telefone);

  commands.push(rect(0, 760, 595, 82, COLORS.white));
  if (logoAsset) {
    const maxW = 112;
    const maxH = 40;
    const scale = Math.min(maxW / logoAsset.width, maxH / logoAsset.height);
    const drawW = logoAsset.width * scale;
    const drawH = logoAsset.height * scale;
    commands.push("q\n" + drawW.toFixed(2) + " 0 0 " + drawH.toFixed(2) + " 35 791 cm\n/Logo Do\nQ");
  } else {
    commands.push(text(38, 805, "CONTABILIDADE PJ", 8.5, COLORS.navy, true));
  }
  commands.push(text(164, 827, clipText(legalName, 82), 8.2, COLORS.navy, true));
  commands.push(text(164, 813, "CNPJ: " + cnpj + "  |  Inscricao Municipal: " + municipal, 6.7, COLORS.text));
  commands.push(text(164, 799, "Abertura: " + opening + "  |  CEP: " + cep + "  |  Telefone: " + phone, 6.7, COLORS.text));
  commands.push(text(164, 785, "Endereco: " + address, 6.7, COLORS.text));
  commands.push(text(164, 771, "E-mail: " + email, 6.7, COLORS.text));
  commands.push(line(34, 760, 561, 760, COLORS.gold, 1.1));
  commands.push(text(42, 742, title, 9.5, COLORS.navy, true));
  commands.push(text(430, 742, subtitle, 7.5, COLORS.muted));
  commands.push(line(42, 731, 553, 731, COLORS.grid, 0.65));
  commands.push(line(42, 29, 553, 29, COLORS.grid, 0.55));
  const footerCnpj = empresa.cnpj ? "CNPJ " + ascii(empresa.cnpj) : "CNPJ nao informado";
  commands.push(text(42, 16, "Relatorio gerencial - Contabilidade PJ - " + footerCnpj, 5.8, COLORS.muted));
  commands.push(text(493, 16, "Pagina " + activeReportContext.pageNumber + " de " + activeReportContext.totalPages, 6, COLORS.muted, true));
}

function drawIdentityBlock(commands) {
  const empresa = activeReportContext.empresa || {};
  const socios = activeReportContext.socios || [];
  const companyRows = [
    "Razao Social: " + companyDisplayValue(empresa.razaoSocial),
    "CNPJ: " + companyDisplayValue(empresa.cnpj) + "  |  Inscricao Municipal: " + companyDisplayValue(empresa.inscricaoMunicipal),
    "Data de abertura: " + formatDisplayDate(empresa.dataAbertura),
    "Endereco: " + companyDisplayValue(empresa.endereco),
    "CEP: " + companyDisplayValue(empresa.cep) + "  |  Telefone: " + companyDisplayValue(empresa.telefone),
    "E-mail: " + companyDisplayValue(empresa.email),
  ];
  const wrappedCompany = companyRows.flatMap(row => wrap(row, 126));
  const companyHeight = 24 + wrappedCompany.length * 11;
  const startY = 715;
  const companyBottom = startY - companyHeight;
  commands.push(rect(42, companyBottom, 511, companyHeight, [0.985, 0.985, 0.98], COLORS.grid, 0.65));
  commands.push(text(54, startY - 16, "DADOS CADASTRAIS DA EMPRESA", 8.2, COLORS.navy, true));
  let y = startY - 31;
  wrappedCompany.forEach(row => {
    commands.push(text(54, y, row, 7.1, COLORS.text));
    y -= 11;
  });

  const partnerRows = socios.length
    ? socios.map((socio, index) => (index + 1) + ". " + companyDisplayValue(socio.nome) + "  |  CPF: " + formatDisplayCpf(socio.cpf))
    : ["Nenhum socio cadastrado."];
  const wrappedPartners = partnerRows.flatMap(row => wrap(row, 126));
  const partnerHeight = 24 + wrappedPartners.length * 11;
  const partnerTop = companyBottom - 9;
  const partnerBottom = partnerTop - partnerHeight;
  commands.push(rect(42, partnerBottom, 511, partnerHeight, [0.985, 0.985, 0.98], COLORS.grid, 0.65));
  commands.push(text(54, partnerTop - 16, "QUADRO SOCIETARIO", 8.2, COLORS.navy, true));
  y = partnerTop - 31;
  wrappedPartners.forEach(row => {
    commands.push(text(54, y, row, 7.1, COLORS.text));
    y -= 11;
  });
  return partnerBottom - 14;
}

function textRows(commands, rows, startY = 760) {
  let y = startY;
  if (activeReportContext.pageNumber === 1 && !activeReportContext.identityRendered) {
    y = drawIdentityBlock(commands);
    activeReportContext.identityRendered = true;
  }
  rows.forEach((row) => {
    wrap(row, 105).forEach((wrapped) => {
      if (y < 34) return;
      commands.push(text(42, y, wrapped, 8.5));
      y -= 12;
    });
    y -= 2;
  });
}

function pageForMonthly(title, subtitle, chartBuilder, lines = []) {
  return () => {
    const c = [];
    reportHeader(c, title, subtitle);
    if (chartBuilder) chartBuilder(c);
    if (lines.length) textRows(c, lines, 250);
    return c;
  };
}

export async function generateMonthlyReportPdf({
  year,
  month,
  monthLabel = MONTHS[month] || "",
  stats,
  taxes = {},
  transactions = [],
  empresa = {},
  socios = [],
}) {
  const logoAsset = await getLogoAsset();
  const recMes = (transactions || []).filter(t => t?.tipo === "receita");
  const despesasMes = (transactions || []).filter(t => t?.tipo === "despesa");
  const endo = recMes.filter(t => t.especialidade === "Endodontia").reduce((s,t)=>s + Number(t.valor || 0),0);
  const orto = recMes.filter(t => t.especialidade === "Ortodontia").reduce((s,t)=>s + Number(t.valor || 0),0);
  const outros = recMes.filter(t => !t.especialidade).reduce((s,t)=>s + Number(t.valor || 0),0);

  // Mantém exatamente os dados do mês selecionado e apresenta as obrigações
  // antes dos gráficos, como no primeiro resumo do relatório anual.
  const das = Number(taxes.das) || 0;
  const inss = Number(taxes.inss) || 0;
  const irrf = Number(taxes.irrf) || 0;
  const contabilidade = Number(taxes.contabilidade) || 0;
  const proLabore = Number(taxes.proLabore) || 0;
  const totalObrigacoes = das + inss + irrf + contabilidade;
  const receitaTotal = Number(stats?.receitaTotal) || 0;
  const despesaTotal = Number(stats?.despesaTotal) || 0;
  const resultado = Number(stats?.resultado) || 0;
  const distribuicao = Number(stats?.distribuicaoTotal) || 0;
  const margem = receitaTotal ? (resultado / receitaTotal) * 100 : 0;
  const ticketMedio = Number(stats?.ticketMedio) || 0;

  const sorted = [...transactions].sort((a,b) => {
    const da = String(a?.data || "");
    const db = String(b?.data || "");
    if (da !== db) return db.localeCompare(da);
    return String(b?.id || "").localeCompare(String(a?.id || ""));
  });

  const transactionLines = sorted.map((tx) => {
    const tipo = tx.tipo === "receita"
      ? "RECEITA"
      : tx.tipo === "distribuicao"
        ? "DISTRIBUICAO"
        : "DESPESA";
    return `${tx.data || "-"} | ${tipo} | ${money(tx.valor)} | ${tx.nome || tx.categoria || "-"}`;
  });

  const clinicDefinitions = [
    { label: "Endodontia", color: COLORS.navyMid, matches: transaction => transaction.especialidade === "Endodontia" },
    { label: "Ortodontia", color: COLORS.gold, matches: transaction => transaction.especialidade === "Ortodontia" },
    { label: "Outros", color: COLORS.muted, matches: transaction => !transaction.especialidade },
  ];
  const clinicGroups = clinicDefinitions.map(definition => {
    const byClinic = new Map();
    recMes.filter(definition.matches).forEach(transaction => {
      const label = String(transaction.nome || "Sem identificacao");
      byClinic.set(label, (byClinic.get(label) || 0) + Number(transaction.valor || 0));
    });
    const items = [...byClinic.entries()]
      .map(([label, value]) => ({ label, value }))
      .filter(item => item.value > 0)
      .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label, "pt-BR"));
    return {
      label: definition.label,
      color: definition.color,
      items,
      total: items.reduce((sum, item) => sum + item.value, 0),
    };
  }).filter(group => group.items.length > 0);
  const clinicPages = paginateClinicGroups(clinicGroups);
  const pages = [];

  // Página 1: mesmo padrão de resumo completo usado no relatório anual.
  pages.push(() => {
    const c = [];
    reportHeader(c, `RELATORIO MENSAL - ${ascii(monthLabel).toUpperCase()} ${year}`, "Resumo");
    textRows(c, [
      "RESUMO DO MES",
      `Receita total: ${money(receitaTotal)}`,
      `Despesas totais: ${money(despesaTotal)}`,
      `Lucro liquido: ${money(resultado)}`,
      `Impostos pagos: ${money(das + inss + irrf)}`,
      `Pro-labore: ${money(proLabore)}`,
      `INSS: ${money(inss)}`,
      `IRRF PF: ${money(irrf)}`,
      `Distribuicao de lucros: ${money(distribuicao)}`,
      `Margem liquida: ${percent(margem)}`,
      `Ticket medio: ${money(ticketMedio)}`,
      `Quantidade de receitas: ${Number(stats?.quantidadeReceitas) || 0}`,
      `Quantidade de despesas: ${Number(stats?.quantidadeDespesas) || 0}`,
      `Quantidade de distribuicoes: ${Number(stats?.quantidadeDistribuicoes) || 0}`,
      "",
      "IMPOSTOS E OBRIGACOES DO MES",
      `DAS: ${money(das)}`,
      `INSS: ${money(inss)}`,
      `IRRF PF: ${money(irrf)}`,
      `Contabilidade: ${money(contabilidade)}`,
      `Total das obrigacoes: ${money(totalObrigacoes)}`,
      "",
      "Os valores acima correspondem ao mes selecionado e sao os mesmos dados usados no aplicativo.",
    ], 760);
    return c;
  });

  // Página 2: todos os gráficos existentes na aba Estatística mensal.
  pages.push(() => {
    const c = [];
    reportHeader(c, `RELATORIO MENSAL - ${ascii(monthLabel).toUpperCase()} ${year}`, "Graficos");
    pieChart(c, 42, 445, 245, 190, [
      {name:"Endodontia", value:endo, color:COLORS.navyMid},
      {name:"Ortodontia", value:orto, color:COLORS.gold},
      {name:"Outros", value:outros, color:COLORS.muted},
    ].filter(item => item.value > 0), "Receita por Especialidade");
    pieChart(c, 308, 445, 245, 190, [
      {name:"Receitas", value:recMes.reduce((s,t)=>s+Number(t.valor||0),0), color:COLORS.navyMid},
      {name:"Despesas", value:despesasMes.reduce((s,t)=>s+Number(t.valor||0),0), color:COLORS.red},
    ].filter(item => item.value > 0), "Receitas vs Despesas");
    textRows(c, [
      "Os graficos acima usam os mesmos dados do aplicativo.",
      "A receita por especialidade considera Endodontia, Ortodontia e Outros.",
      "Receitas vs Despesas considera todos os lancamentos financeiros do mes.",
    ], 360);
    return c;
  });

  const transactionPageSize = 24;
  const transactionChunks = [];
  for (let i = 0; i < transactionLines.length; i += transactionPageSize) {
    transactionChunks.push(transactionLines.slice(i, i + transactionPageSize));
  }
  // O gráfico de clínicas acompanha os grupos da tela e pagina todas as clínicas, sem truncar após o top 9.
  for (let i = 0; i < clinicPages.length; i += 1) {
    pages.push(() => {
      const c = [];
      const subtitle = i === 0
        ? "Receita por clinica"
        : "Receita por clinica - continuacao " + (i + 1);
      reportHeader(c, `RELATORIO MENSAL - ${ascii(monthLabel).toUpperCase()} ${year}`, subtitle);
      clinicChart(c, 42, 485, 511, 220, clinicPages[i], "Receita por Clinica", receitaTotal);

      if (clinicPages.length === 1) {
        textRows(c, [
          "DETALHAMENTO DOS LANCAMENTOS",
          "Total de registros: " + sorted.length,
          ...(transactionChunks[0] || ["Nenhum lancamento registrado neste mes."]),
        ], 455);
      } else if (i === clinicPages.length - 1 && transactionChunks.length === 0) {
        textRows(c, [
          "DETALHAMENTO DOS LANCAMENTOS",
          "Total de registros: 0",
          "Nenhum lancamento registrado neste mes.",
        ], 455);
      }
      return c;
    });
  }

  // Quando o gráfico ocupa mais de uma página, o detalhamento começa depois dele.
  if (clinicPages.length > 1 && transactionChunks.length > 0) {
    pages.push(() => {
      const c = [];
      const endIndex = Math.min(transactionPageSize, sorted.length);
      reportHeader(c, `RELATORIO MENSAL - ${ascii(monthLabel).toUpperCase()} ${year}`, `Lancamentos 1-${endIndex}`);
      textRows(c, [
        "DETALHAMENTO DOS LANCAMENTOS",
        "Total de registros: " + sorted.length,
        ...transactionChunks[0],
      ], 760);
      return c;
    });
  }

  // As páginas seguintes garantem que nenhum lançamento seja descartado.
  for (let i = 1; i < transactionChunks.length; i += 1) {
    pages.push(() => {
      const c = [];
      reportHeader(
        c,
        `RELATORIO MENSAL - ${ascii(monthLabel).toUpperCase()} ${year}`,
        `Lancamentos ${i * transactionPageSize + 1}-${Math.min((i + 1) * transactionPageSize, sorted.length)}`
      );
      textRows(c, transactionChunks[i], 760);
      return c;
    });
  }
  return makePdf(pages, logoAsset, empresa, socios);
}


function transactionPdfType(transaction) {
  if (transaction?.tipo === "receita") return { label: "RECEITA", color: COLORS.navyMid };
  if (transaction?.tipo === "distribuicao") return { label: "DISTRIBUICAO DE LUCRO", color: COLORS.gold };
  return { label: "DESPESA", color: COLORS.red };
}

function transactionPdfName(transaction) {
  return transaction?.nome
    || transaction?.beneficiarioNome
    || transaction?.categoria
    || transaction?.descricao
    || "Sem identificacao";
}

function transactionPdfCardLayout(transaction) {
  const nameLines = wrap("Nome da clinica: " + transactionPdfName(transaction), 76).slice(0, 2);
  const description = transaction?.descricao
    && String(transaction.descricao).trim() !== String(transaction?.nome || "").trim()
    ? wrap(transaction.descricao, 86).slice(0, 1)
    : [];
  return {
    nameLines,
    description,
    height: 82 + Math.max(0, nameLines.length - 1) * 10 + description.length * 9,
  };
}

function transactionIdentityBottom(empresa = {}, socios = []) {
  const companyRows = [
    "Razao Social: " + companyDisplayValue(empresa.razaoSocial),
    "CNPJ: " + companyDisplayValue(empresa.cnpj) + "  |  Inscricao Municipal: " + companyDisplayValue(empresa.inscricaoMunicipal),
    "Data de abertura: " + formatDisplayDate(empresa.dataAbertura),
    "Endereco: " + companyDisplayValue(empresa.endereco),
    "CEP: " + companyDisplayValue(empresa.cep) + "  |  Telefone: " + companyDisplayValue(empresa.telefone),
    "E-mail: " + companyDisplayValue(empresa.email),
  ];
  const wrappedCompany = companyRows.flatMap(row => wrap(row, 126));
  const companyHeight = 24 + wrappedCompany.length * 11;
  const companyBottom = 715 - companyHeight;
  const partnerRows = socios.length
    ? socios.map((socio, index) => (index + 1) + ". " + companyDisplayValue(socio.nome) + "  |  CPF: " + formatDisplayCpf(socio.cpf))
    : ["Nenhum socio cadastrado."];
  const wrappedPartners = partnerRows.flatMap(row => wrap(row, 126));
  const partnerHeight = 24 + wrappedPartners.length * 11;
  const partnerTop = companyBottom - 9;
  const partnerBottom = partnerTop - partnerHeight;
  return partnerBottom - 14;
}

function drawTransactionPdfCard(commands, transaction, topY) {
  const layout = transactionPdfCardLayout(transaction);
  const height = layout.height;
  const bottom = topY - height;
  const type = transactionPdfType(transaction);
  const amount = money(transaction?.valor);
  const issueNumber = transaction?.tipo === "receita"
    ? (transaction.numeroNota || (transaction.notaGerada ? "Emitida" : "Pendente"))
    : "-";
  const issueDate = transaction?.dataEmissao ? formatDisplayDate(transaction.dataEmissao) : "-";
  const paymentDate = transaction?.data ? formatDisplayDate(transaction.data) : "-";
  const specialty = transaction?.especialidade || "-";
  const tooth = transaction?.dente ? "Dente " + transaction.dente : "-";

  commands.push(rect(42, bottom, 511, height, [0.995, 0.993, 0.988], COLORS.grid, 0.65));
  commands.push(rect(42, bottom, 3, height, type.color));
  commands.push(text(54, topY - 14, type.label, 7.1, type.color, true));
  commands.push(text(Math.max(442, 518 - amount.length * 4.15), topY - 14, amount, 8.8, type.color, true));

  let y = topY - 29;
  layout.nameLines.forEach((entry, index) => {
    commands.push(text(54, y, entry, 8.1, COLORS.navy, true));
    y -= index === layout.nameLines.length - 1 ? 10 : 10;
  });
  layout.description.forEach(entry => {
    commands.push(text(54, y, "Descricao: " + entry, 6.5, COLORS.muted));
    y -= 9;
  });

  commands.push(text(54, y - 1, "Especialidade: " + clipText(specialty, 28), 6.5, COLORS.text));
  commands.push(text(320, y - 1, "Unidade dentaria: " + clipText(tooth, 18), 6.5, COLORS.text));
  y -= 12;
  commands.push(text(54, y - 1, "Data pagamento: " + paymentDate, 6.5, COLORS.text));
  commands.push(text(224, y - 1, "Numero NF: " + clipText(issueNumber, 18), 6.5, COLORS.text));
  commands.push(text(386, y - 1, "Emissao: " + issueDate, 6.5, COLORS.text));
  commands.push(line(54, bottom + 5, 541, bottom + 5, COLORS.grid, 0.4));
  return bottom - 8;
}

export async function generateTransactionsReportPdf({
  transactions = [],
  empresa = {},
  socios = [],
}) {
  const logoAsset = await getLogoAsset();
  const source = Array.isArray(transactions) ? transactions : [];
  const sorted = [...source].sort((a, b) => {
    const dateA = /^\d{4}-\d{2}-\d{2}$/.test(String(a?.data || "")) ? String(a.data) : "";
    const dateB = /^\d{4}-\d{2}-\d{2}$/.test(String(b?.data || "")) ? String(b.data) : "";
    return dateB.localeCompare(dateA) || String(b?.id || "").localeCompare(String(a?.id || ""));
  });

  const firstStartY = transactionIdentityBottom(empresa, socios) - 31;
  const pageGroups = [{ transactions: [], firstPage: true }];
  let pageIndex = 0;
  let cursorY = firstStartY;

  for (const transaction of sorted) {
    const card = transactionPdfCardLayout(transaction);
    if (cursorY - card.height < 48) {
      pageGroups.push({ transactions: [], firstPage: false });
      pageIndex += 1;
      cursorY = 715;
    }
    pageGroups[pageIndex].transactions.push(transaction);
    cursorY -= card.height + 7;
  }

  const dateValues = sorted
    .map(transaction => String(transaction?.data || ""))
    .filter(value => /^\d{4}-\d{2}-\d{2}$/.test(value))
    .sort();
  const periodLabel = dateValues.length
    ? formatDisplayDate(dateValues[0]) + " a " + formatDisplayDate(dateValues[dateValues.length - 1])
    : "Sem datas informadas";

  const pages = pageGroups.map((group, index) => () => {
    const c = [];
    const startIndex = pageGroups.slice(0, index).reduce((sum, page) => sum + page.transactions.length, 0);
    const endIndex = startIndex + group.transactions.length;
    const subtitle = sorted.length
      ? (group.firstPage && !group.transactions.length
        ? "Identificacao"
        : "Registros " + (startIndex + 1) + "-" + endIndex + " / " + sorted.length)
      : "Sem registros";
    reportHeader(c, "RELATORIO COMPLETO DE LANCAMENTOS", subtitle);

    let y = 715;
    if (group.firstPage) {
      y = drawIdentityBlock(c);
      activeReportContext.identityRendered = true;
      c.push(text(42, y, "TOTAL DE LANCAMENTOS: " + sorted.length, 8, COLORS.navy, true));
      y -= 13;
      c.push(text(42, y, "PERIODO: " + periodLabel, 7, COLORS.muted));
      y -= 18;
    }

    if (!group.transactions.length) {
      c.push(text(54, y - 15, "Nenhum lancamento cadastrado.", 8.5, COLORS.muted));
      return c;
    }

    for (const transaction of group.transactions) {
      y = drawTransactionPdfCard(c, transaction, y);
    }
    return c;
  });

  return makePdf(pages, logoAsset, empresa, socios);
}

export async function generateAnnualReportPdf({ year, rows = [], empresa = {}, socios = [] }) {
  const logoAsset = await getLogoAsset();
  const allRows = Array.isArray(rows) ? rows : [];
  const active = allRows.filter(r => r?.ativo);
  const receita = active.reduce((s,r)=>s+Number(r.receita||0),0);
  const despesa = active.reduce((s,r)=>s+Number(r.despesa||0),0);
  const lucro = active.reduce((s,r)=>s+Number(r.lucro||0),0);
  const impostos = active.reduce((s,r)=>s+Number(r.impostos||0),0);
  const distribuicao = active.reduce((s,r)=>s+Number(r.distribuicao||0),0);
  const pl = active.reduce((s,r)=>s+Number(r.pl||0),0);
  const inss = active.reduce((s,r)=>s+Number(r.inss||0),0);
  const irrf = active.reduce((s,r)=>s+Number(r.irrf||0),0);
  const receitaMonths = active.filter(r=>Number(r.receita||0)>0);
  const mediaReceita = receitaMonths.length ? receita / receitaMonths.length : 0;
  const data = allRows.map((r,i)=>({...r, mesLabel:r.mesLabel || SHORT_MONTHS[i], mesIndex:i}));

  const charts = [
    ["receita", "Receita total", COLORS.navyMid],
    ["despesa", "Despesas totais", COLORS.red],
    ["despesaOperacional", "Custos operacionais", COLORS.gold],
    ["composicaoCustos", "Composicao dos custos operacionais", COLORS.gold, "category"],
    ["custosOperacionaisSobreReceita", "Custos operacionais / Receita (%)", COLORS.gold, "percent"],
    ["margemGerencial", "Margem gerencial (%)", COLORS.green, "percent"],
    ["cargaTributariaSobreReceita", "Carga tributaria estimada / Receita (%)", COLORS.red, "percent"],
    ["lucro", "Lucro liquido", COLORS.green],
    ["impostos", "Impostos pagos", COLORS.red],
    ["pl", "Pro-labore", COLORS.gold],
    ["inss", "INSS", COLORS.purple],
    ["irrf", "IRRF PF", COLORS.red],
    ["distribuicao", "Distribuicao de lucros", COLORS.gold],
    ["margem", "Margem liquida", COLORS.navyMid],
    ["mediaReceitaAcumulada", "Receita media mensal", COLORS.muted],
    ["evolucao", "Evolucao mes a mes", COLORS.muted],
  ];

  const prepared = data.map(r => ({
    ...r,
    evolucao: r.mesIndex === 0 ? 0 : Number(r.receita||0) - Number(data[r.mesIndex-1]?.receita||0),
  }));

  const pages = [];
  pages.push(() => {
    const c=[];
    reportHeader(c, `RELATORIO ANUAL - ${year}`, "Resumo");
    textRows(c, [
      "RESUMO DO ANO",
      `Receita total: ${money(receita)}`,
      `Despesas totais: ${money(despesa)}`,
      `Resultado dos lancamentos (receita - despesas): ${money(lucro)}`,
      `Impostos pagos: ${money(impostos)}`,
      `Pro-labore: ${money(pl)}`,
      `INSS: ${money(inss)}`,
      `IRRF PF: ${money(irrf)}`,
      `Distribuicao de lucros: ${money(distribuicao)}`,
      `Margem do resultado dos lancamentos: ${percent((lucro/(receita||1))*100)}`,
      `Receita media mensal: ${money(mediaReceita)}`,
      "",
      "Os meses sem lancamentos nao possuem barras no aplicativo e tambem nao sao plotados no PDF.",
      "A linha sobreposta aos graficos de barras representa a media movel de 3 meses.",
    ], 760);
    return c;
  });


  // Página 2: demonstração gerencial com todos os trimestres, antes dos gráficos.
  pages.push(() => {
    const c = [];
    reportHeader(c, "RELATORIO ANUAL - " + year, "DRE trimestral");
    drawQuarterlyManagementTable(c, allRows);
    return c;
  });

  for (let i=0;i<charts.length;i+=2) {
    pages.push(() => {
      const c=[];
      reportHeader(c, `RELATORIO ANUAL - ${year}`, `Graficos ${i+1}-${Math.min(i+2,charts.length)}`);
      for (let j=0;j<2;j++) {
        const ch=charts[i+j]; if(!ch) continue;
        const [key,title,color,type]=ch;
        const local = prepared.filter(r=>r.ativo);
        const chartY = j===0 ? 395 : 65;
        const chartHeight = j===0 ? 300 : 280;
        if (type === "category") {
          const composition = getAnnualExpenseComposition(active, 8).map(item => ({
            label: item.categoria,
            value: item.valor,
            color,
          }));
          horizontalBars(c, 42, chartY, 511, chartHeight, composition, title);
        } else {
          const formatter = type === "percent" ? (v=>percent(v)) : fmtShort;
          barChart(c, 42, chartY, 511, chartHeight, local, key, title, color, formatter);
        }
      }
      return c;
    });
  }

  pages.push(() => {
    const c=[];
    reportHeader(c, `RELATORIO ANUAL - ${year}`, "Receita x Despesa x Lucro");
    comboChart(c, 42, 380, 511, 310, prepared);
    textRows(c, [
      "",
      "DETALHAMENTO DOS IMPOSTOS",
      "Mes | DAS | INSS | IRRF PF | Total",
      ...allRows.map(r => `${r.mesLabel || SHORT_MONTHS[r.mesIndex]} | ${money(r.das)} | ${money(r.inss)} | ${money(r.irrf)} | ${money(r.impostos)}`),
    ], 355);
    return c;
  });

  return makePdf(pages, logoAsset, empresa, socios);
}

export async function openPdfBlob(blob, filename = "contabilidade-pj-relatorio.pdf") {
  if (!(blob instanceof Blob) || blob.size < 100) throw new Error("PDF invalido.");
  // iOS/Safari pode rejeitar navigator.share para determinados PDFs.
  // Nesse caso, usamos automaticamente a abertura do Blob como fallback.
  if (typeof navigator !== "undefined" && navigator.share && typeof File !== "undefined") {
    try {
      const file = new File([blob], filename, { type: "application/pdf" });
      const canShareFiles = typeof navigator.canShare !== "function"
        ? true
        : navigator.canShare({ files: [file] });

      if (canShareFiles) {
        await navigator.share({ files: [file], title: filename.replace(/\.pdf$/i, "") });
        return;
      }
    } catch (error) {
      if (error?.name === "AbortError") return;
      logger.production('api.pdf_share_fallback', { category: 'api', operation: 'share_pdf_fallback', code: error?.code, status: error?.status });
    }
  }

  const url = URL.createObjectURL(blob);
  try {
    if (typeof document !== "undefined") {
      const link = document.createElement("a");
      link.href = url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.download = filename;
      link.style.display = "none";
      document.body.appendChild(link);
      link.click();
      link.remove();
    } else if (typeof window !== "undefined") {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 120000);
  }
}
