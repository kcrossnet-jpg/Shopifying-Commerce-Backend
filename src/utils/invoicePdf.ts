import type { OrderRecord } from '../types/store';
import { formatOrderStatusLabel, paiseToINR } from './shopBackend';

function sanitizeAscii(input: string | null | undefined): string {
  if (!input) return '';
  return input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/₹/g, 'Rs. ')
    .replace(/[×✕]/g, 'x')
    .replace(/[·•]/g, '-')
    .replace(/[–—]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function pdfEscapeText(input: string): string {
  return sanitizeAscii(input)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function formatRs(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return `Rs. ${safe.toLocaleString('en-IN')}`;
}

function formatInvoiceDate(rawDate: string | undefined): string {
  if (!rawDate) return 'Date unavailable';
  const parsed = new Date(rawDate);
  if (Number.isNaN(parsed.getTime())) return sanitizeAscii(rawDate);
  return parsed.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function wrapTextLines(input: string, maxChars: number): string[] {
  const clean = sanitizeAscii(input);
  if (!clean) return [''];
  if (clean.length <= maxChars) return [clean];

  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    if (word.length > maxChars) {
      if (current) {
        lines.push(current);
        current = '';
      }
      for (let i = 0; i < word.length; i += maxChars) {
        lines.push(word.slice(i, i + maxChars));
      }
      continue;
    }
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [''];
}

function estimateTextWidth(text: string, fontSize: number, bold: boolean): number {
  const clean = sanitizeAscii(text);
  let factor = 0;
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if ("ilI1.,:;|!'` ".includes(ch)) {
      factor += 0.28;
    } else if ('MWmw@%&'.includes(ch)) {
      factor += 0.88;
    } else if (ch >= 'A' && ch <= 'Z') {
      factor += 0.68;
    } else if ('-_/()[]{}'.includes(ch)) {
      factor += 0.36;
    } else {
      factor += 0.54;
    }
  }
  return factor * fontSize * (bold ? 1.06 : 1);
}

type RgbColor = readonly [number, number, number];

interface PdfPageBuilder {
  cmds: string[];
  addText: (
    x: number,
    y: number,
    text: string,
    opts?: {
      font?: 'F1' | 'F2';
      size?: number;
      color?: RgbColor;
      align?: 'left' | 'right';
    }
  ) => void;
  addRect: (
    x: number,
    y: number,
    w: number,
    h: number,
    fillColor?: RgbColor | null,
    strokeColor?: RgbColor | null,
    lineWidth?: number
  ) => void;
  addLine: (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    strokeColor?: RgbColor,
    lineWidth?: number
  ) => void;
}

function createPageBuilder(): PdfPageBuilder {
  const cmds: string[] = [];
  const fmt = (n: number) => n.toFixed(2);
  const rgb = ([r, g, b]: RgbColor) =>
    `${(r / 255).toFixed(3)} ${(g / 255).toFixed(3)} ${(b / 255).toFixed(3)}`;

  return {
    cmds,
    addText(x, y, text, opts = {}) {
      const font = opts.font ?? 'F1';
      const size = opts.size ?? 10;
      const color = opts.color ?? ([28, 22, 19] as const);
      const escaped = pdfEscapeText(text);
      let drawX = x;
      if (opts.align === 'right') {
        const w = estimateTextWidth(text, size, font === 'F2');
        drawX = Math.max(40, x - w);
      }
      cmds.push(
        `BT /${font} ${fmt(size)} Tf ${rgb(color)} rg 1 0 0 1 ${fmt(drawX)} ${fmt(y)} Tm (${escaped}) Tj ET`
      );
    },
    addRect(x, y, w, h, fillColor, strokeColor, lineWidth = 0.75) {
      cmds.push('q');
      if (fillColor) cmds.push(`${rgb(fillColor)} rg`);
      if (strokeColor) cmds.push(`${fmt(lineWidth)} w ${rgb(strokeColor)} RG`);
      cmds.push(`${fmt(x)} ${fmt(y)} ${fmt(w)} ${fmt(h)} re`);
      if (fillColor && strokeColor) cmds.push('B');
      else if (fillColor) cmds.push('f');
      else cmds.push('S');
      cmds.push('Q');
    },
    addLine(x1, y1, x2, y2, strokeColor = [234, 225, 216], lineWidth = 0.75) {
      cmds.push(
        `q ${fmt(lineWidth)} w ${rgb(strokeColor)} RG ${fmt(x1)} ${fmt(y1)} m ${fmt(x2)} ${fmt(y2)} l S Q`
      );
    },
  };
}

export function getOrderInvoiceFilename(orderNumber: string): string {
  const clean = sanitizeAscii(orderNumber || 'ORDER')
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return `kcross-order-${clean || 'ORDER'}.pdf`;
}

function getOrderStageLabel(order: OrderRecord): string {
  if (order.status === 'paid' && order.paymentMethod === 'COD') {
    return 'Placed';
  }
  return formatOrderStatusLabel(order.status);
}

function getPaymentModeLabel(method: OrderRecord['paymentMethod']): string {
  switch (method) {
    case 'COD':
      return 'Cash / UPI at Doorstep (COD)';
    case 'UPI':
      return 'UPI Instant Payment';
    case 'ONLINE':
      return 'Online Card / NetBanking';
  }
}

function getPaymentStatusLabel(order: OrderRecord): {
  label: string;
  isHighlight: boolean;
} {
  if (order.status === 'cancelled') {
    return { label: 'CANCELLED', isHighlight: true };
  }
  if (order.paymentMethod === 'COD') {
    return { label: 'PAY ON DELIVERY (COD)', isHighlight: true };
  }
  if (order.status === 'pending_payment') {
    return { label: 'PAYMENT PENDING', isHighlight: true };
  }
  return { label: 'PAID IN FULL', isHighlight: false };
}

export function generateOrderInvoicePdf(
  order: OrderRecord,
  options?: { storeName?: string }
): Uint8Array {
  const ink: RgbColor = [28, 22, 19];
  const accent: RgbColor = [194, 65, 12];
  const muted: RgbColor = [110, 96, 88];
  const cream: RgbColor = [250, 246, 241];
  const border: RgbColor = [223, 213, 203];
  const darkBorder: RgbColor = [68, 56, 49];
  const forest: RgbColor = [30, 70, 42];
  const white: RgbColor = [255, 255, 255];

  const brandName = sanitizeAscii(options?.storeName || 'kcross india store') || 'kcross india store';
  const orderNumber = sanitizeAscii(order.orderNumber) || 'ORDER';
  const invoiceNumber = `INV-${orderNumber.toUpperCase()}`;
  const dateLabel = formatInvoiceDate(order.createdAt);
  const stageLabel = getOrderStageLabel(order);
  const isCod = order.paymentMethod === 'COD';
  const paymentStatus = getPaymentStatusLabel(order);
  const paymentRef = order.payments?.[0]?.providerPaymentId || null;

  const items =
    order.items.length > 0
      ? order.items
      : [
          {
            productId: 'order',
            title: 'Storefront Order',
            sku: 'WEB-ITEM',
            price: order.totalAmount,
            unitPricePaise: order.totalPaise,
            quantity: 1,
            lineTotalPaise: order.totalPaise,
          },
        ];

  const totalUnits = items.reduce(
    (sum, item) => sum + Math.max(1, Number(item.quantity) || 1),
    0
  );

  const pages: PdfPageBuilder[] = [];
  let page = createPageBuilder();
  pages.push(page);

  const drawHeader = (p: PdfPageBuilder, pageNum: number) => {
    p.addRect(0, 836, 595, 6, accent);
    p.addText(40, 808, brandName, { font: 'F2', size: 18, color: ink });
    p.addText(
      40,
      793,
      'kcrossindia.store  |  Beauty, Skincare, Salon Haircare & Fragrance',
      { font: 'F1', size: 8.5, color: muted }
    );
    p.addText(
      40,
      779,
      `Sold By: ${brandName} (Mumbai Studio Hub, India)`,
      { font: 'F2', size: 8, color: ink }
    );
    p.addText(
      40,
      766,
      'Support: kcross.net@gmail.com  |  100% Authentic Direct Sourcing',
      { font: 'F1', size: 8, color: muted }
    );

    p.addText(555, 808, 'TAX INVOICE', {
      font: 'F2',
      size: 16,
      color: accent,
      align: 'right',
    });
    p.addText(555, 794, 'ORIGINAL FOR RECIPIENT', {
      font: 'F2',
      size: 7.5,
      color: muted,
      align: 'right',
    });
    p.addText(555, 779, `Invoice No: ${invoiceNumber}`, {
      font: 'F2',
      size: 9.5,
      color: ink,
      align: 'right',
    });
    p.addText(
      555,
      766,
      pageNum > 1
        ? `Order #${orderNumber}  |  Page ${pageNum}`
        : `Order #${orderNumber}  |  Date: ${dateLabel}`,
      { font: 'F1', size: 8.5, color: muted, align: 'right' }
    );
    p.addLine(40, 750, 555, 750, darkBorder, 1.2);
  };

  drawHeader(page, 1);

  let y = 736;
  const locationParts = [
    order.city,
    order.state,
    order.postalCode && order.postalCode !== '—' ? order.postalCode : '',
  ]
    .filter(Boolean)
    .join(' - ');
  const fullAddress = [
    order.address && order.address !== 'Online Website Order' ? order.address : order.address,
    locationParts,
  ]
    .filter(Boolean)
    .join(', ');
  const addressLines = wrapTextLines(fullAddress, 42);
  const deliveryLines = wrapTextLines(
    'Dispatching within 24 hours - 2-4 working days',
    38
  );

  const hasPhone = Boolean(order.phone && order.phone !== '—');
  const leftHeight =
    38 +
    (order.customerEmail ? 13 : 0) +
    (hasPhone ? 12 : 0) +
    addressLines.length * 12 +
    14;
  const rightHeight = 58 + (paymentRef ? 12 : 0) + deliveryLines.length * 11.5;
  const infoBoxHeight = 20 + Math.max(88, leftHeight, rightHeight);

  page.addRect(40, y - infoBoxHeight, 515, infoBoxHeight, white, border, 0.8);
  page.addRect(40, y - 20, 515, 20, cream, border, 0.8);
  page.addLine(297, y, 297, y - infoBoxHeight, border, 0.8);

  page.addText(52, y - 13, 'BILL TO & SHIP TO', {
    font: 'F2',
    size: 8,
    color: accent,
  });
  page.addText(309, y - 13, 'INVOICE & PAYMENT DETAILS', {
    font: 'F2',
    size: 8,
    color: accent,
  });

  const infoTop = y - 20;
  page.addText(
    52,
    infoTop - 16,
    order.customerName || `${brandName} Customer`,
    { font: 'F2', size: 10, color: ink }
  );

  let leftY = infoTop - 29;
  if (order.customerEmail) {
    page.addText(52, leftY, order.customerEmail, {
      font: 'F1',
      size: 8.5,
      color: muted,
    });
    leftY -= 13;
  }
  if (hasPhone) {
    page.addText(52, leftY, `Phone: ${order.phone}`, {
      font: 'F1',
      size: 8,
      color: muted,
    });
    leftY -= 12;
  }
  for (const line of addressLines) {
    page.addText(52, leftY, line, { font: 'F1', size: 8.5, color: ink });
    leftY -= 12;
  }
  page.addText(
    52,
    leftY - 2,
    `Place of Supply: ${order.city ? `${order.city}, India` : 'Pan-India'}`,
    { font: 'F1', size: 8, color: muted }
  );

  page.addText(309, infoTop - 16, `Invoice Date: ${dateLabel}`, {
    font: 'F1',
    size: 8.5,
    color: ink,
  });
  page.addText(309, infoTop - 29, `Order Stage: ${stageLabel}`, {
    font: 'F1',
    size: 8.5,
    color: ink,
  });
  page.addText(
    309,
    infoTop - 42,
    `Payment Mode: ${getPaymentModeLabel(order.paymentMethod)}`,
    { font: 'F1', size: 8.5, color: ink }
  );
  page.addText(309, infoTop - 55, `Status: ${paymentStatus.label}`, {
    font: 'F2',
    size: 8.5,
    color: paymentStatus.isHighlight ? accent : forest,
  });

  let rightY = infoTop - 68;
  if (paymentRef) {
    page.addText(309, rightY, `Ref: ${paymentRef}`, {
      font: 'F1',
      size: 8,
      color: muted,
    });
    rightY -= 12;
  }
  for (const line of deliveryLines) {
    page.addText(309, rightY, line, { font: 'F1', size: 8, color: forest });
    rightY -= 11.5;
  }

  y -= infoBoxHeight + 20;

  const drawColumnDividers = (
    p: PdfPageBuilder,
    topY: number,
    bottomY: number
  ) => {
    p.addLine(68, topY, 68, bottomY, border, 0.6);
    p.addLine(338, topY, 338, bottomY, border, 0.6);
    p.addLine(384, topY, 384, bottomY, border, 0.6);
    p.addLine(468, topY, 468, bottomY, border, 0.6);
  };

  const drawItemsHeader = (p: PdfPageBuilder, topY: number): number => {
    p.addText(40, topY + 7, 'ITEMIZED PARTICULARS', {
      font: 'F2',
      size: 8.5,
      color: accent,
    });
    p.addRect(40, topY - 22, 515, 22, cream, darkBorder, 0.8);
    drawColumnDividers(p, topY, topY - 22);
    p.addText(50, topY - 14, '#', { font: 'F2', size: 8, color: ink });
    p.addText(78, topY - 14, 'ITEM DESCRIPTION & VARIANT', {
      font: 'F2',
      size: 8,
      color: ink,
    });
    p.addText(372, topY - 14, 'QTY', {
      font: 'F2',
      size: 8,
      color: ink,
      align: 'right',
    });
    p.addText(458, topY - 14, 'UNIT RATE', {
      font: 'F2',
      size: 8,
      color: ink,
      align: 'right',
    });
    p.addText(545, topY - 14, 'AMOUNT', {
      font: 'F2',
      size: 8,
      color: ink,
      align: 'right',
    });
    return topY - 22;
  };

  y = drawItemsHeader(page, y);

  const ensureSpace = (neededHeight: number) => {
    if (y - neededHeight < 80) {
      page = createPageBuilder();
      pages.push(page);
      drawHeader(page, pages.length);
      y = 722;
      y = drawItemsHeader(page, y);
    }
  };

  for (let idx = 0; idx < items.length; idx += 1) {
    const item = items[idx];
    const titleLines = wrapTextLines(item.title || 'Product', 44);
    const variantText =
      item.sku && item.sku !== 'WEB-ITEM'
        ? `Variant / SKU: ${item.sku} (GST Incl.)`
        : 'Variant: Standard (GST Incl.)';
    const variantLines = wrapTextLines(variantText, 44);
    const rowHeight = Math.max(
      32,
      12 + titleLines.length * 11.5 + variantLines.length * 10
    );

    ensureSpace(rowHeight);
    page.addRect(
      40,
      y - rowHeight,
      515,
      rowHeight,
      idx % 2 === 1 ? cream : white,
      border,
      0.6
    );
    drawColumnDividers(page, y, y - rowHeight);

    page.addText(50, y - 14, String(idx + 1), {
      font: 'F1',
      size: 8.5,
      color: muted,
    });

    let itemY = y - 13.5;
    for (const line of titleLines) {
      page.addText(78, itemY, line, { font: 'F2', size: 9, color: ink });
      itemY -= 11.5;
    }
    for (const line of variantLines) {
      page.addText(78, itemY, line, { font: 'F1', size: 8, color: muted });
      itemY -= 10;
    }

    const qty = Math.max(1, Number(item.quantity) || 1);
    const unitPrice = item.unitPricePaise
      ? paiseToINR(item.unitPricePaise)
      : Number(item.price) || 0;
    const lineTotal = item.lineTotalPaise
      ? paiseToINR(item.lineTotalPaise)
      : unitPrice * qty;

    page.addText(372, y - 15, String(qty), {
      font: 'F2',
      size: 9,
      color: ink,
      align: 'right',
    });
    page.addText(458, y - 15, unitPrice > 0 ? formatRs(unitPrice) : '-', {
      font: 'F1',
      size: 8.5,
      color: muted,
      align: 'right',
    });
    page.addText(
      545,
      y - 15,
      lineTotal > 0 ? formatRs(lineTotal) : 'Included',
      { font: 'F2', size: 9, color: ink, align: 'right' }
    );

    y -= rowHeight;
  }

  const summaryHeight = 98;
  if (y - summaryHeight - 42 < 60) {
    page = createPageBuilder();
    pages.push(page);
    drawHeader(page, pages.length);
    y = 720;
  }

  y -= 16;
  page.addRect(40, y - summaryHeight, 255, summaryHeight, white, border, 0.8);
  page.addRect(40, y - 20, 255, 20, cream, border, 0.8);
  page.addText(50, y - 13, 'DECLARATION & TAX SUMMARY', {
    font: 'F2',
    size: 8,
    color: accent,
  });
  page.addText(
    50,
    y - 36,
    `Total Quantity: ${totalUnits} unit(s) across ${items.length} item(s)`,
    { font: 'F2', size: 8.5, color: ink }
  );
  page.addText(
    50,
    y - 51,
    'Tax Note: All prices inclusive of applicable GST.',
    { font: 'F1', size: 8, color: muted }
  );
  page.addText(
    50,
    y - 65,
    'Authenticity: 100% Authentic Direct Brand Sourcing.',
    { font: 'F1', size: 8, color: muted }
  );
  page.addText(50, y - summaryHeight + 14, `Authorized Signatory: ${brandName}`, {
    font: 'F2',
    size: 8,
    color: ink,
  });

  page.addRect(
    307,
    y - summaryHeight,
    248,
    summaryHeight,
    white,
    darkBorder,
    0.9
  );
  const subtotal = Number.isFinite(order.totalAmount)
    ? order.totalAmount
    : paiseToINR(order.totalPaise);
  page.addText(319, y - 19, 'Taxable / Item Subtotal', {
    font: 'F1',
    size: 9,
    color: muted,
  });
  page.addText(543, y - 19, formatRs(subtotal), {
    font: 'F1',
    size: 9,
    color: ink,
    align: 'right',
  });
  page.addText(319, y - 36, 'Shipping & Handling', {
    font: 'F1',
    size: 9,
    color: muted,
  });
  page.addText(543, y - 36, 'FREE', {
    font: 'F2',
    size: 9,
    color: forest,
    align: 'right',
  });

  page.addRect(307, y - summaryHeight, 248, 30, cream, darkBorder, 0.9);
  const totalRowY = y - summaryHeight + 11;
  page.addText(
    319,
    totalRowY,
    isCod ? 'PAYABLE ON DELIVERY' : 'INVOICE TOTAL',
    { font: 'F2', size: 10, color: ink }
  );
  page.addText(543, totalRowY, formatRs(subtotal), {
    font: 'F2',
    size: 11.5,
    color: accent,
    align: 'right',
  });

  pages.forEach((pg, idx) => {
    pg.addLine(40, 50, 555, 50, border, 0.7);
    pg.addText(
      40,
      35,
      `${brandName} (kcrossindia.store) - Computer-generated Tax Invoice. No physical signature required.`,
      { font: 'F1', size: 8, color: muted }
    );
    pg.addText(555, 35, `Page ${idx + 1} of ${pages.length}`, {
      font: 'F2',
      size: 8,
      color: ink,
      align: 'right',
    });
  });

  const encoder = new TextEncoder();
  const pageIds = pages.map((_, idx) => 5 + idx * 2);
  const objects: Array<{ id: number; body: string }> = [
    { id: 1, body: '1 0 obj<< /Type /Catalog /Pages 2 0 R >>endobj\n' },
    {
      id: 2,
      body: `2 0 obj\n<< /Type /Pages /Kids [${pageIds
        .map((id) => `${id} 0 R`)
        .join(' ')}] /Count ${pages.length} >>\nendobj\n`,
    },
    {
      id: 3,
      body: '3 0 obj<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>endobj\n',
    },
    {
      id: 4,
      body: '4 0 obj<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>endobj\n',
    },
  ];

  pages.forEach((pg, idx) => {
    const pageObjId = 5 + idx * 2;
    const contentObjId = pageObjId + 1;
    const streamContent = pg.cmds.join('');
    const streamBytes = encoder.encode(streamContent).length;
    objects.push({
      id: pageObjId,
      body: `${pageObjId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentObjId} 0 R >>\nendobj\n`,
    });
    objects.push({
      id: contentObjId,
      body: `${contentObjId} 0 obj\n<< /Length ${streamBytes} >>\nstream\n${streamContent}endstream\nendobj\n`,
    });
  });

  const headerBytes = new Uint8Array([
    ...encoder.encode('%PDF-1.4'),
    37,
    226,
    227,
    207,
    211,
    10,
  ]);
  const chunks: Uint8Array[] = [headerBytes];
  const offsets: number[] = [0];
  let byteOffset = headerBytes.length;

  for (const obj of objects) {
    offsets.push(byteOffset);
    const bytes = encoder.encode(obj.body);
    chunks.push(bytes);
    byteOffset += bytes.length;
  }

  const xrefOffset = byteOffset;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i += 1) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  chunks.push(encoder.encode(xref + trailer));

  const totalLength = chunks.reduce((sum, c) => sum + c.length, 0);
  const result = new Uint8Array(totalLength);
  let pos = 0;
  for (const c of chunks) {
    result.set(c, pos);
    pos += c.length;
  }
  return result;
}
