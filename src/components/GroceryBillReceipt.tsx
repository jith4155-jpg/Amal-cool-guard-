import React from 'react';

export interface GroceryBillLineItem {
  key?: string;
  name: string;
  unitLabel?: string;
  quantity: number;
  rate?: number;
  amount: number;
  isPackage?: boolean;
  itemsList?: string;
}

export interface GroceryBillReceiptProps {
  storeName?: string;
  billNumber?: string;
  dateText?: string;
  paymentLabel?: string;
  paymentRef?: string;
  items: GroceryBillLineItem[];
  subtotal?: number;
  savings?: number;
  deliveryCharge?: number;
  deliveryDistanceKm?: number;
  grandTotal: number;
  isMl?: boolean;
  compact?: boolean;
  showPrintButton?: boolean;
  footerNote?: string;
  className?: string;
}

/**
 * Parses saved `groceryItemsSummary` strings into structured bill rows so past
 * grocery orders in OrdersView also render as a real itemized cash-memo bill.
 */
export function parseGrocerySummaryToBillItems(
  summary?: string,
  fallbackTitle?: string,
  fallbackSubtotal?: number,
  fallbackQty?: number
): GroceryBillLineItem[] {
  const raw = String(summary || '').trim();
  if (!raw) {
    if (fallbackTitle) {
      const qty = Math.max(1, Number(fallbackQty || 1));
      const amt = Math.max(0, Number(fallbackSubtotal || 0));
      return [
        {
          name: fallbackTitle,
          quantity: qty,
          rate: qty > 0 ? Math.round((amt / qty) * 100) / 100 : amt,
          amount: amt,
        },
      ];
    }
    return [];
  }

  // Split safely on commas that are NOT inside [...] or (...)
  const tokens: string[] = [];
  let current = '';
  let bracketDepth = 0;
  let parenDepth = 0;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch === '[') bracketDepth += 1;
    else if (ch === ']' && bracketDepth > 0) bracketDepth -= 1;
    else if (ch === '(') parenDepth += 1;
    else if (ch === ')' && parenDepth > 0) parenDepth -= 1;

    if (ch === ',' && bracketDepth === 0 && parenDepth === 0) {
      const trimmed = current.trim();
      if (trimmed) tokens.push(trimmed);
      current = '';
    } else {
      current += ch;
    }
  }
  const last = current.trim();
  if (last) tokens.push(last);

  const parsed: GroceryBillLineItem[] = tokens.map((token, idx) => {
    // Pattern 1: Combo Pack -> 🎁 Pack Name [Combo Pack] (Qty: 2) [Rice, Sugar] ₹500
    const comboMatch = token.match(
      /^(?:🎁\s*)?(.+?)\s*\[Combo Pack\]\s*\(Qty:\s*(\d+)\)\s*(?:\[(.*?)\])?\s*₹([\d.,]+)$/i
    );
    if (comboMatch) {
      const qty = Math.max(1, Number(comboMatch[2] || 1));
      const amt = Number(String(comboMatch[4]).replace(/,/g, '')) || 0;
      return {
        key: `combo_${idx}`,
        name: comboMatch[1].trim(),
        unitLabel: 'Combo Pack',
        quantity: qty,
        rate: qty > 0 ? Math.round((amt / qty) * 100) / 100 : amt,
        amount: amt,
        isPackage: true,
        itemsList: comboMatch[3]?.trim() || undefined,
      };
    }

    // Pattern 2: Standard item -> Matta Rice (1kg × 2) ₹120
    const stdMatch = token.match(
      /^(.+?)\s*\((.+?)\s*[×x*]\s*(\d+)\)\s*₹([\d.,]+)$/i
    );
    if (stdMatch) {
      const qty = Math.max(1, Number(stdMatch[3] || 1));
      const amt = Number(String(stdMatch[4]).replace(/,/g, '')) || 0;
      return {
        key: `item_${idx}`,
        name: stdMatch[1].trim(),
        unitLabel: stdMatch[2].trim(),
        quantity: qty,
        rate: qty > 0 ? Math.round((amt / qty) * 100) / 100 : amt,
        amount: amt,
      };
    }

    // Pattern 3: Fallback with trailing ₹price
    const trailingPriceMatch = token.match(/^(.+?)\s*₹([\d.,]+)$/);
    if (trailingPriceMatch) {
      const amt = Number(String(trailingPriceMatch[2]).replace(/,/g, '')) || 0;
      return {
        key: `raw_${idx}`,
        name: trailingPriceMatch[1].trim(),
        quantity: 1,
        rate: amt,
        amount: amt,
      };
    }

    return {
      key: `txt_${idx}`,
      name: token,
      quantity: 1,
      amount: 0,
    };
  });

  return parsed;
}

function formatBillMoney(amount: number): string {
  const num = Number.isFinite(amount) ? amount : 0;
  return Number.isInteger(num) ? `₹${num}` : `₹${num.toFixed(2)}`;
}

export default function GroceryBillReceipt({
  storeName,
  billNumber,
  dateText,
  paymentLabel,
  paymentRef,
  items,
  subtotal,
  savings = 0,
  deliveryCharge,
  deliveryDistanceKm,
  grandTotal,
  isMl = false,
  compact = false,
  showPrintButton = false,
  footerNote,
  className = '',
}: GroceryBillReceiptProps) {
  const resolvedStore = storeName || (isMl ? 'അമൽ ഡെയ്‌ലി മാർട്ട്' : 'AMAL DAILY MART');
  const computedSubtotal =
    typeof subtotal === 'number'
      ? subtotal
      : items.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
  const totalQty = items.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0);
  const hasRates = items.some(item => typeof item.rate === 'number' && item.rate > 0);
  const hasExplicitAmounts = items.some(item => Number(item.amount) > 0);

  return (
    <div
      className={`print-label-sheet bg-white text-slate-900 border border-slate-300 rounded-xl shadow-xs overflow-hidden font-sans w-full max-w-full ${className}`}
      style={{ colorScheme: 'light' }}
    >
      {/* Top Receipt Perforated Accent Bar */}
      <div className="h-1.5 bg-slate-900" aria-hidden="true" />

      <div className={compact ? 'p-3 space-y-2' : 'p-4 sm:p-5 space-y-3'}>
        {/* Store Cash Memo Header — NO pickup/drop address */}
        <div className="text-center border-b border-dashed border-slate-400 pb-2.5 space-y-0.5">
          <p className={`font-display font-black tracking-wide uppercase text-slate-900 ${compact ? 'text-xs' : 'text-sm sm:text-base'}`}>
            {resolvedStore}
          </p>
          <p className="text-[10px] font-bold tracking-widest uppercase text-slate-500">
            {isMl ? 'ക്യാഷ് മെമ്മോ / ഗ്രോസറി ബിൽ' : 'CASH MEMO / GROCERY BILL'}
          </p>
        </div>

        {/* Bill Metadata (Bill No, Date, Payment) */}
        {(billNumber || dateText || paymentLabel || paymentRef) && (
          <div className="border-b border-dashed border-slate-400 pb-2 text-[10.5px] sm:text-[11px] font-mono text-slate-700 space-y-0.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              {billNumber && (
                <span>
                  <span className="font-bold text-slate-900">{isMl ? 'ബിൽ നമ്പർ:' : 'BILL NO:'}</span>{' '}
                  #{billNumber}
                </span>
              )}
              {dateText && <span>{dateText}</span>}
            </div>
            {(paymentLabel || paymentRef) && (
              <div className="flex items-center justify-between gap-2 flex-wrap">
                {paymentLabel && (
                  <span>
                    <span className="font-bold text-slate-900">{isMl ? 'പേയ്മെന്റ്:' : 'PAY:'}</span>{' '}
                    {paymentLabel}
                  </span>
                )}
                {paymentRef && (
                  <span className="text-[10px] text-slate-500 truncate max-w-[180px]">
                    Ref: {paymentRef}
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        {/* Itemized Table */}
        <div className="w-full overflow-x-auto">
          <table className="w-full text-left border-collapse tabular-nums">
            <thead>
              <tr className="border-b border-dashed border-slate-400 text-[10px] font-extrabold uppercase tracking-wider text-slate-600">
                <th className="py-1.5 pr-2 font-extrabold">
                  {isMl ? 'സാധനം' : 'Item'}
                </th>
                <th className="py-1.5 px-1.5 text-center font-extrabold whitespace-nowrap">
                  {isMl ? 'എണ്ണം' : 'Qty'}
                </th>
                {!compact && hasRates && (
                  <th className="py-1.5 px-1.5 text-right font-extrabold whitespace-nowrap">
                    {isMl ? 'വില' : 'Rate'}
                  </th>
                )}
                {hasExplicitAmounts && (
                  <th className="py-1.5 pl-1.5 text-right font-extrabold whitespace-nowrap">
                    {isMl ? 'തുക' : 'Amt'}
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-dotted divide-slate-200 text-[11px] sm:text-xs">
              {items.map((item, idx) => (
                <tr key={item.key || `${item.name}_${idx}`} className="align-top">
                  <td className="py-1.5 pr-2 min-w-0">
                    <p className="font-bold text-slate-900 leading-snug break-words">
                      {item.name}
                    </p>
                    {item.unitLabel && (
                      <p className="text-[10px] font-medium text-slate-500 leading-tight">
                        {item.unitLabel}
                      </p>
                    )}
                    {item.isPackage && item.itemsList && (
                      <p className="text-[9.5px] text-slate-500 leading-tight mt-0.5 break-words">
                        {item.itemsList}
                      </p>
                    )}
                  </td>
                  <td className="py-1.5 px-1.5 text-center font-mono font-bold text-slate-800 whitespace-nowrap">
                    {item.quantity}
                  </td>
                  {!compact && hasRates && (
                    <td className="py-1.5 px-1.5 text-right font-mono text-slate-600 whitespace-nowrap">
                      {item.rate && item.rate > 0 ? formatBillMoney(item.rate) : '—'}
                    </td>
                  )}
                  {hasExplicitAmounts && (
                    <td className="py-1.5 pl-1.5 text-right font-mono font-extrabold text-slate-900 whitespace-nowrap">
                      {item.amount > 0 ? formatBillMoney(item.amount) : '—'}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Totals Breakdown */}
        <div className="border-t border-dashed border-slate-400 pt-2 space-y-1 text-[11px] sm:text-xs font-mono tabular-nums">
          <div className="flex items-center justify-between text-slate-600">
            <span>
              {isMl ? `ആകെ ഇനങ്ങൾ (${items.length}) · എണ്ണം (${totalQty})` : `Items (${items.length}) · Qty (${totalQty})`}
            </span>
            <span className="font-bold text-slate-900">
              {formatBillMoney(computedSubtotal > 0 ? computedSubtotal : grandTotal)}
            </span>
          </div>

          {savings > 0 && (
            <div className="flex items-center justify-between text-emerald-700 font-bold">
              <span>{isMl ? 'ലാഭം / ഡിസ്കൗണ്ട്' : 'Savings / Discount'}</span>
              <span>−{formatBillMoney(savings)}</span>
            </div>
          )}

          {typeof deliveryCharge === 'number' && (
            <div className="flex items-center justify-between text-slate-600">
              <span>
                {isMl ? 'ഡെലിവറി ചാർജ്' : 'Delivery Charge'}
                {typeof deliveryDistanceKm === 'number' && deliveryDistanceKm > 0
                  ? ` (${deliveryDistanceKm} km)`
                  : ''}
              </span>
              <span className={deliveryCharge === 0 ? 'font-extrabold text-emerald-700' : 'font-bold text-slate-900'}>
                {deliveryCharge === 0 ? (isMl ? 'FREE' : 'FREE') : formatBillMoney(deliveryCharge)}
              </span>
            </div>
          )}

          <div className="flex items-center justify-between border-t-2 border-dashed border-slate-900 pt-2 mt-1.5 text-slate-900">
            <span className="font-display font-black uppercase tracking-wider text-xs sm:text-sm">
              {isMl ? 'ആകെ തുക' : 'GRAND TOTAL'}
            </span>
            <span className="font-mono font-black text-base sm:text-lg">
              {formatBillMoney(grandTotal)}
            </span>
          </div>
        </div>

        {/* Footer */}
        <div className="border-t border-dashed border-slate-300 pt-2 flex items-center justify-between gap-2 flex-wrap">
          <p className="text-[10px] font-medium text-slate-500">
            {footerNote || (isMl ? 'നന്ദി! വീണ്ടും സന്ദർശിക്കുക.' : 'Thank you for shopping with us!')}
          </p>
          {showPrintButton && (
            <button
              type="button"
              onClick={() => window.print()}
              className="print:hidden text-[10.5px] font-extrabold text-slate-800 border border-slate-300 hover:bg-slate-100 px-2.5 py-1 rounded-lg transition cursor-pointer"
            >
              🖨 {isMl ? 'പ്രിന്റ് ബിൽ' : 'Print Bill'}
            </button>
          )}
        </div>
      </div>

      {/* Bottom Receipt Accent Bar */}
      <div className="h-1 bg-slate-900" aria-hidden="true" />
    </div>
  );
}
