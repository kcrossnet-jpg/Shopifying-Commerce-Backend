import React from 'react';
import { FileText, Printer, X } from 'lucide-react';
import type { OrderRecord } from '../types/store';
import { formatINR } from '../utils/pricing';
import { formatOrderStatusLabel, paiseToINR } from '../utils/shopBackend';

interface PrintOrderReceiptModalProps {
  order: OrderRecord | null;
  storeName?: string;
  onClose: () => void;
  onDownloadPdf?: (order: OrderRecord) => void;
}

export const PrintOrderReceiptModal: React.FC<PrintOrderReceiptModalProps> = ({
  order,
  storeName = 'kcross india store',
  onClose,
  onDownloadPdf,
}) => {
  if (!order) return null;

  const isCod = order.paymentMethod === 'COD';
  const invoiceNumber = `INV-${order.orderNumber.toUpperCase()}`;
  const placedLabel = new Date(order.createdAt).toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  const totalUnits = order.items.reduce((sum, item) => sum + item.quantity, 0);

  return (
    <div
      className="fixed inset-0 z-50 bg-zinc-950/50 print:bg-white print:static flex items-center justify-center p-4 print:p-0 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="print-receipt-title"
    >
      <div className="bg-white border border-stone-200 rounded-xl print:rounded-none print:border-0 w-full max-w-2xl max-h-[92vh] print:max-h-none flex flex-col overflow-hidden shadow-2xl print:shadow-none">
        {/* Modal Toolbar (hidden on print) */}
        <div className="px-6 py-3.5 bg-stone-50 border-b border-stone-200 flex items-center justify-between gap-3 print:hidden">
          <div>
            <h2
              id="print-receipt-title"
              className="text-sm font-semibold text-zinc-900"
            >
              Print Order Receipt · {order.orderNumber}
            </h2>
            <p className="text-xs text-stone-500">
              Tax Invoice &amp; Dispatch Slip ready for A4 or thermal print
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onDownloadPdf && (
              <button
                type="button"
                onClick={() => onDownloadPdf(order)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-700 bg-white border border-stone-200 hover:bg-stone-100 rounded-lg transition-colors whitespace-nowrap"
              >
                <FileText className="w-3.5 h-3.5 text-rose-900" />
                <span>Download PDF</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-rose-900 hover:bg-rose-950 rounded-lg transition-colors whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print Receipt</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close print order modal"
              className="p-1.5 text-stone-500 hover:text-zinc-900 hover:bg-stone-200/70 rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Printable Document Area */}
        <div className="flex-1 overflow-y-auto print:overflow-visible bg-white">
          <div className="h-1.5 bg-[#C2410C]" />
          <div className="p-6 sm:p-8 space-y-6 text-zinc-900">
            {/* Store & Tax Invoice Header */}
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 pb-4 border-b border-zinc-800">
              <div className="space-y-0.5 min-w-0">
                <div className="text-xl font-bold tracking-tight text-zinc-900">
                  {storeName}
                </div>
                <div className="text-xs text-stone-600">
                  kcrossindia.store · Beauty, Skincare, Salon Haircare &amp; Fragrance
                </div>
                <div className="text-xs font-medium text-zinc-800">
                  Sold By: {storeName} (Mumbai Studio Hub, India)
                </div>
                <div className="text-xs text-stone-500">
                  Support: kcross.net@gmail.com
                </div>
              </div>
              <div className="sm:text-right space-y-0.5 shrink-0">
                <div className="text-lg font-bold tracking-wide text-[#C2410C]">
                  TAX INVOICE
                </div>
                <div className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider">
                  Original For Recipient
                </div>
                <div className="text-xs font-mono font-semibold text-zinc-900">
                  Invoice No: {invoiceNumber}
                </div>
                <div className="text-xs text-stone-600">
                  Order #{order.orderNumber} · {placedLabel}
                </div>
              </div>
            </div>

            {/* Bill To & Payment Details */}
            <div className="grid grid-cols-1 sm:grid-cols-2 border border-stone-300 rounded-lg overflow-hidden text-xs">
              <div className="p-4 sm:border-r border-b sm:border-b-0 border-stone-200 space-y-1">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#C2410C] mb-1.5">
                  Bill To &amp; Ship To
                </div>
                <div className="font-semibold text-sm text-zinc-900">
                  {order.customerName}
                </div>
                {order.customerEmail && (
                  <div className="text-stone-600">{order.customerEmail}</div>
                )}
                <div className="font-mono text-stone-700">{order.phone}</div>
                <div className="pt-1 text-zinc-800">{order.address}</div>
                <div className="text-stone-600">
                  {[order.city, order.state, order.postalCode]
                    .filter((v) => v && v !== '—')
                    .join(', ')}
                </div>
              </div>
              <div className="p-4 space-y-1.5 bg-[#FAF6F1]/50">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#C2410C] mb-1.5">
                  Invoice &amp; Payment Details
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-stone-600">Order Stage:</span>
                  <span className="font-semibold text-zinc-900">
                    {formatOrderStatusLabel(order.status)}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-stone-600">Payment Mode:</span>
                  <span className="font-mono font-medium text-zinc-900">
                    {order.paymentMethod}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-stone-600">Payment Status:</span>
                  <span
                    className={`font-semibold ${
                      isCod ? 'text-[#C2410C]' : 'text-emerald-800'
                    }`}
                  >
                    {order.status === 'cancelled'
                      ? 'CANCELLED'
                      : isCod
                        ? 'PAY ON DELIVERY (COD)'
                        : order.status === 'pending_payment'
                          ? 'PENDING PAYMENT'
                          : 'PAID IN FULL'}
                  </span>
                </div>
                {order.payments[0]?.providerPaymentId && (
                  <div className="flex justify-between gap-2">
                    <span className="text-stone-600">Payment Ref:</span>
                    <span className="font-mono text-zinc-800">
                      {order.payments[0].providerPaymentId}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Itemized Table */}
            <div className="border border-stone-300 rounded-lg overflow-hidden">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#FAF6F1] border-b border-stone-300 text-[11px] font-semibold uppercase tracking-wider text-zinc-800">
                    <th className="py-2.5 pl-3 pr-2 w-8">#</th>
                    <th className="py-2.5 px-2">Item Description</th>
                    <th className="py-2.5 px-2 text-right">Qty</th>
                    <th className="py-2.5 px-2 text-right">Unit Rate</th>
                    <th className="py-2.5 pl-2 pr-3 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-200">
                  {order.items.map((item, idx) => {
                    const unit = item.unitPricePaise
                      ? paiseToINR(item.unitPricePaise)
                      : item.price;
                    const lineTotal = item.lineTotalPaise
                      ? paiseToINR(item.lineTotalPaise)
                      : unit * item.quantity;
                    return (
                      <tr key={`${item.productId}-${idx}`}>
                        <td className="py-2.5 pl-3 pr-2 font-mono text-stone-500">
                          {idx + 1}
                        </td>
                        <td className="py-2.5 px-2">
                          <div className="font-semibold text-zinc-900">
                            {item.title}
                          </div>
                          <div className="text-[11px] font-mono text-stone-500">
                            SKU: {item.sku || 'WEB-ITEM'} (GST Incl.)
                          </div>
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums font-medium">
                          {item.quantity}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-stone-700">
                          {formatINR(unit)}
                        </td>
                        <td className="py-2.5 pl-2 pr-3 text-right font-mono tabular-nums font-semibold text-zinc-900">
                          {formatINR(lineTotal)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Summary & Totals */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-stretch text-xs">
              <div className="border border-stone-200 rounded-lg p-3.5 space-y-1 bg-stone-50/50">
                <div className="font-bold text-[11px] uppercase tracking-wider text-[#C2410C]">
                  Declaration &amp; Tax Summary
                </div>
                <div className="font-medium text-zinc-900">
                  Total Quantity: {totalUnits} unit(s) across {order.items.length} item(s)
                </div>
                <div className="text-stone-600">
                  All prices inclusive of applicable GST. 100% Authentic Direct Sourcing.
                </div>
                <div className="pt-1 font-semibold text-zinc-800">
                  Authorized Signatory: {storeName}
                </div>
              </div>
              <div className="border border-stone-300 rounded-lg overflow-hidden flex flex-col justify-between">
                <div className="p-3.5 space-y-1.5">
                  <div className="flex justify-between text-stone-600">
                    <span>Taxable / Item Subtotal</span>
                    <span className="font-mono tabular-nums text-zinc-900">
                      {formatINR(order.totalAmount)}
                    </span>
                  </div>
                  <div className="flex justify-between text-stone-600">
                    <span>Shipping &amp; Handling</span>
                    <span className="font-semibold text-emerald-800">FREE</span>
                  </div>
                </div>
                <div className="px-3.5 py-2.5 bg-[#FAF6F1] border-t border-stone-300 flex items-center justify-between">
                  <span className="font-bold text-zinc-900">
                    {isCod ? 'PAYABLE ON DELIVERY' : 'INVOICE TOTAL'}
                  </span>
                  <span className="font-mono tabular-nums text-base font-bold text-[#C2410C]">
                    {formatINR(order.totalAmount)}
                  </span>
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-stone-200 text-[11px] text-stone-500 flex items-center justify-between">
              <span>{storeName} · Computer-generated receipt</span>
              <span>Order #{order.orderNumber}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
