import { type GroceryBillLineItem } from '../components/GroceryBillReceipt';

export interface GroceryBillDownloadData {
  storeName?: string;
  billNumber: string;
  dateText?: string;
  paymentLabel?: string;
  paymentRef?: string;
  items: GroceryBillLineItem[];
  subtotal?: number;
  savings?: number;
  deliveryCharge?: number;
  grandTotal: number;
  isMl?: boolean;
}

export interface GroceryCustomerSlipData {
  storeName?: string;
  billNumber: string;
  dateText?: string;
  customerName: string;
  phoneNumber: string;
  address: string;
  pincode?: string;
  paymentLabel?: string;
  grandTotal: number;
  riderName?: string;
  riderPhone?: string;
  itemsCount?: number;
  isMl?: boolean;
}

function fmtMoney(val: number): string {
  const n = Number.isFinite(val) ? val : 0;
  return Number.isInteger(n) ? `Rs.${n}` : `Rs.${n.toFixed(2)}`;
}

function fmtRupee(val: number): string {
  const n = Number.isFinite(val) ? val : 0;
  return Number.isInteger(n) ? `₹${n}` : `₹${n.toFixed(2)}`;
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const raw = String(text || '').trim();
  if (!raw) return [''];
  const words = raw.split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      line = candidate;
    } else {
      if (line) lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines.length > 0 ? lines : [''];
}

function drawDashedLine(
  ctx: CanvasRenderingContext2D,
  x1: number,
  x2: number,
  y: number,
  color = '#94a3b8',
  lineWidth = 1.5
) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.setLineDash([6, 5]);
  ctx.beginPath();
  ctx.moveTo(x1, y);
  ctx.lineTo(x2, y);
  ctx.stroke();
  ctx.restore();
}

function triggerCanvasDownload(canvas: HTMLCanvasElement, filename: string): void {
  const dataUrl = canvas.toDataURL('image/png');
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

/**
 * Generates and downloads a crisp 2x high-DPI retail Cash Memo / Grocery Bill PNG
 * containing ONLY purchased items, quantities, unit rates, line amounts, and totals.
 */
export function downloadGroceryBillPng(data: GroceryBillDownloadData): void {
  const width = 680;
  const padX = 40;
  const contentW = width - padX * 2;
  const fontBody =
    "'Plus Jakarta Sans', 'Noto Sans Malayalam', system-ui, -apple-system, sans-serif";
  const fontMono =
    "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Noto Sans Malayalam', monospace";

  const computedSubtotal =
    typeof data.subtotal === 'number' && data.subtotal > 0
      ? data.subtotal
      : data.items.reduce((s, it) => s + (Number(it.amount) || 0), 0);
  const totalQty = data.items.reduce((s, it) => s + (Number(it.quantity) || 0), 0);

  // First pass: measure exact dynamic canvas height
  const measureCanvas = document.createElement('canvas');
  const mctx = measureCanvas.getContext('2d');
  if (!mctx) return;

  mctx.font = `700 20px ${fontBody}`;
  const itemColW = 300;
  const measuredItems = data.items.map(it => {
    const label = it.unitLabel ? `${it.name} (${it.unitLabel})` : it.name;
    const nameLines = wrapText(mctx, label, itemColW);
    const subLines =
      it.isPackage && it.itemsList
        ? wrapText(mctx, it.itemsList, itemColW).slice(0, 3)
        : [];
    const rowHeight = Math.max(40, nameLines.length * 26 + subLines.length * 18 + 16);
    return { item: it, nameLines, subLines, rowHeight };
  });

  const headerH = 128;
  const metaH = 74;
  const tableHeaderH = 44;
  const itemsH = Math.max(48, measuredItems.reduce((sum, r) => sum + r.rowHeight, 0));
  const totalsH =
    140 +
    (data.savings && data.savings > 0 ? 32 : 0) +
    (typeof data.deliveryCharge === 'number' ? 32 : 0);
  const footerH = 76;
  const height = headerH + metaH + tableHeaderH + itemsH + totalsH + footerH;

  const scale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.scale(scale, scale);

  // White paper background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  // Top dark accent bar
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, width, 12);

  // Subtle border around receipt
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, width - 2, height - 2);

  let y = 52;
  ctx.fillStyle = '#0f172a';
  ctx.textAlign = 'center';
  ctx.font = `800 30px ${fontBody}`;
  ctx.fillText(
    data.storeName || (data.isMl ? 'അമൽ ഡെയ്‌ലി മാർട്ട്' : 'AMAL DAILY MART'),
    width / 2,
    y
  );

  y += 28;
  ctx.fillStyle = '#475569';
  ctx.font = `700 14px ${fontBody}`;
  ctx.fillText(
    data.isMl ? 'ക്യാഷ് മെമ്മോ / ഗ്രോസറി ബിൽ' : 'CASH MEMO / GROCERY BILL',
    width / 2,
    y
  );

  y += 26;
  drawDashedLine(ctx, padX, width - padX, y);

  // Metadata row
  y += 28;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#0f172a';
  ctx.font = `700 16px ${fontMono}`;
  ctx.fillText(`BILL NO: #${data.billNumber}`, padX, y);

  if (data.dateText) {
    ctx.textAlign = 'right';
    ctx.fillStyle = '#334155';
    ctx.font = `600 14px ${fontMono}`;
    ctx.fillText(data.dateText, width - padX, y);
  }

  y += 26;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#334155';
  ctx.font = `700 15px ${fontMono}`;
  ctx.fillText(`PAYMENT: ${data.paymentLabel || 'Cash on Delivery'}`, padX, y);

  if (data.paymentRef) {
    ctx.textAlign = 'right';
    ctx.fillStyle = '#64748b';
    ctx.font = `500 13px ${fontMono}`;
    ctx.fillText(`Ref: ${String(data.paymentRef).slice(0, 22)}`, width - padX, y);
  }

  y += 20;
  drawDashedLine(ctx, padX, width - padX, y);

  // Table header
  const colQtyX = padX + 356;
  const colRateX = padX + 476;
  const colAmtX = width - padX;

  y += 26;
  ctx.fillStyle = '#475569';
  ctx.font = `800 14px ${fontBody}`;
  ctx.textAlign = 'left';
  ctx.fillText('ITEM', padX, y);
  ctx.textAlign = 'center';
  ctx.fillText('QTY', colQtyX, y);
  ctx.textAlign = 'right';
  ctx.fillText('RATE', colRateX, y);
  ctx.fillText('AMT', colAmtX, y);

  y += 14;
  drawDashedLine(ctx, padX, width - padX, y);

  // Item rows
  measuredItems.forEach(({ item, nameLines, subLines, rowHeight }) => {
    const startY = y + 26;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#0f172a';
    ctx.font = `700 18px ${fontBody}`;
    nameLines.forEach((ln, i) => {
      ctx.fillText(ln, padX, startY + i * 24);
    });
    if (subLines.length > 0) {
      ctx.fillStyle = '#64748b';
      ctx.font = `500 13px ${fontBody}`;
      subLines.forEach((ln, i) => {
        ctx.fillText(ln, padX, startY + nameLines.length * 24 + i * 17);
      });
    }

    ctx.textAlign = 'center';
    ctx.fillStyle = '#0f172a';
    ctx.font = `700 17px ${fontMono}`;
    ctx.fillText(String(item.quantity), colQtyX, startY);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#475569';
    ctx.font = `600 16px ${fontMono}`;
    ctx.fillText(item.rate && item.rate > 0 ? fmtRupee(item.rate) : '-', colRateX, startY);

    ctx.fillStyle = '#0f172a';
    ctx.font = `800 18px ${fontMono}`;
    ctx.fillText(item.amount > 0 ? fmtRupee(item.amount) : '-', colAmtX, startY);

    y += rowHeight;
    drawDashedLine(ctx, padX, width - padX, y, '#e2e8f0', 1);
  });

  // Totals block
  y += 12;
  drawDashedLine(ctx, padX, width - padX, y);
  y += 30;

  ctx.textAlign = 'left';
  ctx.fillStyle = '#334155';
  ctx.font = `600 16px ${fontMono}`;
  ctx.fillText(`Items (${data.items.length}) · Qty (${totalQty})`, padX, y);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#0f172a';
  ctx.font = `700 17px ${fontMono}`;
  ctx.fillText(fmtRupee(computedSubtotal > 0 ? computedSubtotal : data.grandTotal), colAmtX, y);

  if (data.savings && data.savings > 0) {
    y += 30;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#047857';
    ctx.font = `700 16px ${fontMono}`;
    ctx.fillText('Savings / Discount', padX, y);
    ctx.textAlign = 'right';
    ctx.fillText(`-${fmtRupee(data.savings)}`, colAmtX, y);
  }

  if (typeof data.deliveryCharge === 'number') {
    y += 30;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#334155';
    ctx.font = `600 16px ${fontMono}`;
    ctx.fillText('Delivery Charge', padX, y);
    ctx.textAlign = 'right';
    ctx.fillStyle = data.deliveryCharge === 0 ? '#047857' : '#0f172a';
    ctx.font = `800 16px ${fontMono}`;
    ctx.fillText(data.deliveryCharge === 0 ? 'FREE' : fmtRupee(data.deliveryCharge), colAmtX, y);
  }

  y += 22;
  drawDashedLine(ctx, padX, width - padX, y, '#0f172a', 2.5);

  y += 38;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#0f172a';
  ctx.font = `800 22px ${fontBody}`;
  ctx.fillText('GRAND TOTAL', padX, y);

  ctx.textAlign = 'right';
  ctx.font = `800 28px ${fontMono}`;
  ctx.fillText(fmtRupee(data.grandTotal), colAmtX, y);

  y += 26;
  drawDashedLine(ctx, padX, width - padX, y);

  // Clean footer
  y += 34;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#64748b';
  ctx.font = `600 14px ${fontBody}`;
  ctx.fillText('Thank you for shopping with Amal Daily Mart!', width / 2, y);

  // Bottom dark accent bar
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, height - 10, width, 10);

  const safeOrderNo = String(data.billNumber || 'bill').replace(/[^a-zA-Z0-9_-]/g, '');
  triggerCanvasDownload(canvas, `Grocery-Bill-${safeOrderNo}.png`);
}

/**
 * Generates and downloads a separate Customer Details & Delivery Address Slip PNG
 * for the rider/admin (kept separate from the pure grocery bill).
 */
export function downloadGroceryCustomerSlipPng(data: GroceryCustomerSlipData): void {
  const width = 640;
  const padX = 36;
  const contentW = width - padX * 2;
  const fontBody =
    "'Plus Jakarta Sans', 'Noto Sans Malayalam', system-ui, -apple-system, sans-serif";
  const fontMono = "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";

  const mcanvas = document.createElement('canvas');
  const mctx = mcanvas.getContext('2d');
  if (!mctx) return;
  mctx.font = `600 19px ${fontBody}`;
  const addressLines = wrapText(
    mctx,
    `${data.address || 'Not provided'}${data.pincode ? ` - ${data.pincode}` : ''}`,
    contentW - 24
  );

  const height = 390 + Math.max(1, addressLines.length) * 28;
  const scale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.scale(scale, scale);

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#0369a1';
  ctx.fillRect(0, 0, width, 12);
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, width - 2, height - 2);

  let y = 50;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#0369a1';
  ctx.font = `800 14px ${fontBody}`;
  ctx.fillText('DELIVERY & CUSTOMER DETAILS SLIP', padX, y);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#0f172a';
  ctx.font = `800 18px ${fontMono}`;
  ctx.fillText(`ORDER #${data.billNumber}`, width - padX, y);

  y += 24;
  drawDashedLine(ctx, padX, width - padX, y);

  y += 34;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#64748b';
  ctx.font = `700 13px ${fontBody}`;
  ctx.fillText('CUSTOMER NAME', padX, y);
  y += 26;
  ctx.fillStyle = '#0f172a';
  ctx.font = `800 22px ${fontBody}`;
  ctx.fillText(data.customerName || 'Customer', padX, y);

  y += 34;
  ctx.fillStyle = '#64748b';
  ctx.font = `700 13px ${fontBody}`;
  ctx.fillText('MOBILE NUMBER', padX, y);
  y += 26;
  ctx.fillStyle = '#0f172a';
  ctx.font = `800 22px ${fontMono}`;
  ctx.fillText(data.phoneNumber || '—', padX, y);

  y += 34;
  ctx.fillStyle = '#64748b';
  ctx.font = `700 13px ${fontBody}`;
  ctx.fillText('DELIVERY ADDRESS', padX, y);

  const addrBoxY = y + 10;
  const addrBoxH = Math.max(54, addressLines.length * 28 + 20);
  ctx.fillStyle = '#f8fafc';
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.5;
  ctx.fillRect(padX, addrBoxY, contentW, addrBoxH);
  ctx.strokeRect(padX, addrBoxY, contentW, addrBoxH);

  ctx.fillStyle = '#0f172a';
  ctx.font = `600 19px ${fontBody}`;
  addressLines.forEach((ln, i) => {
    ctx.fillText(ln, padX + 12, addrBoxY + 30 + i * 28);
  });

  y = addrBoxY + addrBoxH + 30;
  drawDashedLine(ctx, padX, width - padX, y);
  y += 32;

  ctx.textAlign = 'left';
  ctx.fillStyle = '#334155';
  ctx.font = `700 16px ${fontBody}`;
  ctx.fillText(`Payment: ${data.paymentLabel || 'COD'}`, padX, y);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#047857';
  ctx.font = `800 22px ${fontMono}`;
  ctx.fillText(`Total: ${fmtRupee(data.grandTotal)}`, width - padX, y);

  if (data.riderName) {
    y += 32;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#0369a1';
    ctx.font = `700 15px ${fontBody}`;
    ctx.fillText(
      `Assigned Rider: ${data.riderName}${data.riderPhone ? ` (${data.riderPhone})` : ''}`,
      padX,
      y
    );
  }

  ctx.fillStyle = '#0369a1';
  ctx.fillRect(0, height - 10, width, 10);

  const safeOrderNo = String(data.billNumber || 'slip').replace(/[^a-zA-Z0-9_-]/g, '');
  triggerCanvasDownload(canvas, `Customer-Details-${safeOrderNo}.png`);
}

export function buildGroceryCustomerDetailsText(data: GroceryCustomerSlipData): string {
  const lines = [
    `Order: #${data.billNumber}`,
    `Customer: ${data.customerName || '-'}`,
    `Phone: ${data.phoneNumber || '-'}`,
    `Address: ${data.address || '-'}${data.pincode ? ` - ${data.pincode}` : ''}`,
    `Payment: ${data.paymentLabel || 'COD'}`,
    `Total: ${fmtMoney(data.grandTotal)}`,
  ];
  if (data.riderName) {
    lines.push(`Rider: ${data.riderName}${data.riderPhone ? ` (${data.riderPhone})` : ''}`);
  }
  return lines.join('\n');
}
