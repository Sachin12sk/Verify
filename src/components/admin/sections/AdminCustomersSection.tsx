import React, { useMemo, useState } from 'react';
import { ExternalLink, MessageCircle, Search } from 'lucide-react';
import { useStore } from '../../../context/StoreContext';
import { formatISTDateTime } from '../../../services/deliverySchedule';
import { formatRupees } from '../../../services/pricingEngine';

interface CustomerSummary {
  key: string;
  name: string;
  phone: string;
  area: string;
  address: string;
  orderCount: number;
  totalSpent: number;
  lastOrderAt?: string;
}

export const AdminCustomersSection: React.FC = () => {
  const { orders, addresses } = useStore();
  const [query, setQuery] = useState('');

  const customers = useMemo<CustomerSummary[]>(() => {
    const map = new Map<string, CustomerSummary>();
    orders.forEach((order) => {
      const phoneKey = order.customerPhone.replace(/\D/g, '').slice(-10) || order.customerName.toLowerCase();
      const existing = map.get(phoneKey);
      const validSpend = order.status === 'Cancelled' ? 0 : order.total;
      if (existing) {
        existing.orderCount += 1;
        existing.totalSpent += validSpend;
        if (
          !existing.lastOrderAt ||
          order.createdAt > existing.lastOrderAt
        ) {
          existing.lastOrderAt = order.createdAt;
          existing.area = order.areaMohalla || existing.area;
          existing.address = order.address.street || existing.address;
        }
      } else {
        map.set(phoneKey, {
          key: phoneKey,
          name: order.customerName,
          phone: order.customerPhone,
          area: order.areaMohalla || order.address.area,
          address: order.address.street,
          orderCount: 1,
          totalSpent: validSpend,
          lastOrderAt: order.createdAt,
        });
      }
    });

    // Include saved addresses that have a phone/name if not already present
    addresses.forEach((addr) => {
      if (!addr.phone) return;
      const phoneKey = addr.phone.replace(/\D/g, '').slice(-10);
      if (!map.has(phoneKey)) {
        map.set(phoneKey, {
          key: phoneKey,
          name: addr.recipientName || addr.label,
          phone: addr.phone,
          area: addr.area,
          address: addr.street,
          orderCount: 0,
          totalSpent: 0,
        });
      }
    });

    return Array.from(map.values()).sort((a, b) => b.totalSpent - a.totalSpent);
  }, [orders, addresses]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.phone.includes(q) ||
        c.area.toLowerCase().includes(q)
    );
  }, [customers, query]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="h-4 w-4 text-[#738079] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search customer name, phone, area..."
            className="w-full h-10 rounded-xl border border-[#E6E1D3] bg-white pl-9 pr-3 text-[13px] focus:border-[#157A45] focus:outline-none"
          />
        </div>
        <div className="text-[13px] text-[#526058] tabular-nums">
          {customers.length} customers
        </div>
      </div>

      <div className="rounded-2xl bg-white border border-[#E6E1D3] overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center text-[13px] text-[#526058]">
            No customer records yet. Customer profiles appear automatically as orders are placed.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead className="bg-[#FCFCFA] text-[11px] uppercase tracking-wide text-[#738079] border-b border-[#EFECE2]">
                <tr>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Area / Address</th>
                  <th className="px-4 py-3 text-right">Orders</th>
                  <th className="px-4 py-3 text-right">Total Spend</th>
                  <th className="px-4 py-3">Last Order</th>
                  <th className="px-4 py-3 text-right">Contact</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE2]">
                {filtered.map((cust) => {
                  const digits = cust.phone.replace(/\D/g, '');
                  const waDigits =
                    digits.length === 10 ? `91${digits}` : digits;
                  return (
                    <tr key={cust.key} className="hover:bg-[#FCFCFA]">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-[#132219]">
                          {cust.name}
                        </div>
                        <div className="text-[12px] text-[#526058] tabular-nums">
                          {cust.phone}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-[#435249] max-w-[260px]">
                        <div className="font-medium truncate">{cust.area}</div>
                        <div className="text-[11px] text-[#738079] truncate">
                          {cust.address}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums">
                        {cust.orderCount}
                      </td>
                      <td className="px-4 py-3 text-right font-bold text-[#157A45] tabular-nums">
                        {formatRupees(cust.totalSpent)}
                      </td>
                      <td className="px-4 py-3 text-[12px] text-[#526058] whitespace-nowrap tabular-nums">
                        {cust.lastOrderAt
                          ? formatISTDateTime(cust.lastOrderAt)
                          : '—'}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {waDigits.length >= 10 && (
                          <a
                            href={`https://wa.me/${waDigits}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#157A45] hover:underline"
                          >
                            <MessageCircle className="h-3.5 w-3.5" />
                            Chat
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
