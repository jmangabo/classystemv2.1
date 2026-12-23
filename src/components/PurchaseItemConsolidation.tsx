import React, { useMemo, useState } from 'react';
import {
  Package, Search, FileSpreadsheet, ChevronDown, ChevronRight, Layers, FileText
} from 'lucide-react';
import * as XLSX from 'xlsx-js-style';
import { SchoolFinancialForm } from '../types';

const formatPHP = (n: number | undefined | null) =>
  `₱${Number(n || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const normalizeItemName = (raw: string): string =>
  String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');

const normalizeUnit = (raw?: string): string => {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/\.$/, '')
    .replace(/\s+/g, ' ');
  if (!cleaned) return 'pc';
  if (['pc', 'pcs', 'piece', 'pieces'].includes(cleaned)) return 'pc';
  if (['box', 'boxes', 'bx', 'bxs'].includes(cleaned)) return 'box';
  if (['ream', 'reams', 'rm', 'rms'].includes(cleaned)) return 'ream';
  if (['pack', 'packs', 'pk', 'pks', 'pkt'].includes(cleaned)) return 'pack';
  if (['set', 'sets'].includes(cleaned)) return 'set';
  if (['bot', 'bots', 'btl', 'bottle', 'bottles'].includes(cleaned)) return 'bottle';
  if (['unit', 'units'].includes(cleaned)) return 'unit';
  if (['roll', 'rolls'].includes(cleaned)) return 'roll';
  if (['pair', 'pairs'].includes(cleaned)) return 'pair';
  if (['pad', 'pads'].includes(cleaned)) return 'pad';
  if (['book', 'books', 'bk'].includes(cleaned)) return 'book';
  if (['gal', 'gals', 'gallon', 'gallons'].includes(cleaned)) return 'gallon';
  if (['bag', 'bags'].includes(cleaned)) return 'bag';
  if (['can', 'cans'].includes(cleaned)) return 'can';
  if (['tube', 'tubes'].includes(cleaned)) return 'tube';
  if (['sheet', 'sheets'].includes(cleaned)) return 'sheet';
  if (['lot', 'lots'].includes(cleaned)) return 'lot';
  if (['kg', 'kgs', 'kilo', 'kilos', 'kilogram', 'kilograms'].includes(cleaned)) return 'kg';
  if (['l', 'liter', 'liters', 'litre', 'litres'].includes(cleaned)) return 'liter';
  if (['m', 'meter', 'meters', 'metre', 'metres'].includes(cleaned)) return 'meter';
  return cleaned;
};

const formatUnitLabel = (unit: string, qty: number): string => {
  if (unit === 'pc') return qty === 1 ? 'pc' : 'pcs';
  if (unit === 'box') return qty === 1 ? 'box' : 'boxes';
  if (unit === 'ream') return qty === 1 ? 'ream' : 'reams';
  if (unit === 'pack') return qty === 1 ? 'pack' : 'packs';
  if (unit === 'set') return qty === 1 ? 'set' : 'sets';
  if (unit === 'bottle') return qty === 1 ? 'bottle' : 'bottles';
  if (unit === 'unit') return qty === 1 ? 'unit' : 'units';
  if (unit === 'roll') return qty === 1 ? 'roll' : 'rolls';
  if (unit === 'pair') return qty === 1 ? 'pair' : 'pairs';
  if (unit === 'pad') return qty === 1 ? 'pad' : 'pads';
  if (unit === 'book') return qty === 1 ? 'book' : 'books';
  if (unit === 'gallon') return qty === 1 ? 'gallon' : 'gallons';
  if (unit === 'sheet') return qty === 1 ? 'sheet' : 'sheets';
  return unit;
};

export interface ConsolidatedPurchaseSource {
  formId: string;
  formType: string;
  referenceNo: string;
  date: string;
  status: string;
  requester: string;
  unitLabel: string;
  quantity: number;
  unitCost: number;
  amount: number;
}

export interface ConsolidatedPurchaseItem {
  key: string;
  description: string;
  unit: string;
  category: string;
  uacsCode: string;
  totalQuantity: number;
  totalAmount: number;
  avgUnitCost: number;
  requestCount: number;
  sources: ConsolidatedPurchaseSource[];
}

interface PurchaseItemConsolidationProps {
  forms: SchoolFinancialForm[];
  title?: string;
  subtitle?: string;
  defaultSourceScope?: 'PR' | 'PO' | 'PR_PO';
  schoolId?: string;
  onOpenForm?: (form: SchoolFinancialForm) => void;
}

export const PurchaseItemConsolidation: React.FC<PurchaseItemConsolidationProps> = ({
  forms,
  title = 'Consolidated Purchase Items (Auto-Count)',
  subtitle = 'Automatically sums pieces (pc) and units across identical Purchase Request items from teachers and staff.',
  defaultSourceScope = 'PR',
  schoolId = 'school',
  onOpenForm
}) => {
  const [sourceScope, setSourceScope] = useState<'PR' | 'PO' | 'PR_PO'>(defaultSourceScope);
  const [statusScope, setStatusScope] = useState<'active' | 'pending' | 'approved' | 'submitted_approved'>('active');
  const [search, setSearch] = useState('');
  const [expandedKey, setExpandedKey] = useState<string | null>(null);

  const formById = useMemo(() => {
    const map = new Map<string, SchoolFinancialForm>();
    forms.forEach(f => map.set(f.id, f));
    return map;
  }, [forms]);

  const { items, matchedFormsCount, totalQtyAll, totalAmountAll } = useMemo(() => {
    const scopedForms = forms.filter(f => {
      if (sourceScope === 'PR' && f.formType !== 'PR') return false;
      if (sourceScope === 'PO' && f.formType !== 'PO') return false;
      if (sourceScope === 'PR_PO' && f.formType !== 'PR' && f.formType !== 'PO') return false;

      if (statusScope === 'active' && f.status === 'Returned') return false;
      if (statusScope === 'pending' && f.status !== 'Submitted' && f.status !== 'Reviewed') return false;
      if (statusScope === 'approved' && f.status !== 'Approved') return false;
      if (statusScope === 'submitted_approved' && !['Submitted', 'Reviewed', 'Approved'].includes(f.status)) return false;

      return true;
    });

    const map = new Map<string, ConsolidatedPurchaseItem>();
    const formIdsUsed = new Set<string>();
    let grandQty = 0;
    let grandAmount = 0;

    scopedForms.forEach(f => {
      const requester = [f.requestedByName || f.createdByName || f.preparedByName || 'Unknown', f.requestedByUnit ? `(${f.requestedByUnit})` : '']
        .filter(Boolean)
        .join(' ');

      (f.items || []).forEach(line => {
        const descClean = String(line.description || '').trim();
        if (!descClean) return;

        const normName = normalizeItemName(descClean);
        const normUnit = normalizeUnit(line.unit);
        const qty = Number(line.quantity ?? 1) || 0;
        const amt = Number(line.amount ?? (qty * Number(line.unitCost || 0))) || 0;
        const unitCost = Number(line.unitCost || (qty > 0 ? amt / qty : 0)) || 0;
        const key = `${normName}__${normUnit}`;

        if (!map.has(key)) {
          map.set(key, {
            key,
            description: descClean,
            unit: normUnit,
            category: line.category || 'Other MOOE Expenses',
            uacsCode: line.uacsCode || '',
            totalQuantity: 0,
            totalAmount: 0,
            avgUnitCost: 0,
            requestCount: 0,
            sources: []
          });
        }

        const entry = map.get(key)!;
        entry.totalQuantity += qty;
        entry.totalAmount += amt;
        if (!entry.uacsCode && line.uacsCode) entry.uacsCode = line.uacsCode;
        entry.sources.push({
          formId: f.id,
          formType: f.formType,
          referenceNo: f.referenceNo,
          date: f.date || '',
          status: f.status,
          requester,
          unitLabel: line.unit?.trim() || normUnit,
          quantity: qty,
          unitCost,
          amount: amt
        });

        formIdsUsed.add(f.id);
        grandQty += qty;
        grandAmount += amt;
      });
    });

    const q = search.trim().toLowerCase();
    const list = Array.from(map.values())
      .map(entry => {
        const uniqueForms = new Set(entry.sources.map(s => s.formId));
        return {
          ...entry,
          requestCount: uniqueForms.size,
          avgUnitCost: entry.totalQuantity > 0 ? entry.totalAmount / entry.totalQuantity : 0
        };
      })
      .filter(entry => {
        if (!q) return true;
        const inSources = entry.sources.some(s =>
          `${s.referenceNo} ${s.requester}`.toLowerCase().includes(q)
        );
        return (
          entry.description.toLowerCase().includes(q) ||
          entry.unit.toLowerCase().includes(q) ||
          entry.category.toLowerCase().includes(q) ||
          inSources
        );
      })
      .sort((a, b) =>
        b.requestCount - a.requestCount ||
        b.totalQuantity - a.totalQuantity ||
        a.description.localeCompare(b.description)
      );

    return {
      items: list,
      matchedFormsCount: formIdsUsed.size,
      totalQtyAll: grandQty,
      totalAmountAll: grandAmount
    };
  }, [forms, sourceScope, statusScope, search]);

  const handleExportExcel = () => {
    const rows = items.map((item, idx) => ({
      '#': idx + 1,
      'Item Description': item.description,
      Unit: formatUnitLabel(item.unit, item.totalQuantity),
      'Total Quantity': item.totalQuantity,
      'Requests Combined': item.requestCount,
      'Category': item.category,
      'UACS Code': item.uacsCode,
      'Avg. Unit Cost (PHP)': Number(item.avgUnitCost.toFixed(2)),
      'Total Estimated Amount (PHP)': Number(item.totalAmount.toFixed(2)),
      'Source PR / PO & Requesters': item.sources
        .map(s => `${s.referenceNo} (${s.requester}: ${s.quantity} ${formatUnitLabel(item.unit, s.quantity)})`)
        .join('; ')
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Consolidated Items');
    XLSX.writeFile(wb, `Consolidated_Purchase_Items_${schoolId}_${sourceScope}.xlsx`);
  };

  return (
    <div className="bg-white border border-sky-200 rounded-2xl shadow-sm overflow-hidden">
      {/* Header */}
      <div className="px-5 py-4 bg-gradient-to-r from-sky-50/80 to-indigo-50/40 border-b border-sky-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-sky-600 text-white flex items-center justify-center shrink-0 shadow-sm">
            <Package size={18} />
          </div>
          <div>
            <h3 className="text-sm font-black text-slate-900">{title}</h3>
            <p className="text-[11px] text-slate-500 mt-0.5">{subtitle}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={sourceScope}
            onChange={e => setSourceScope(e.target.value as 'PR' | 'PO' | 'PR_PO')}
            className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl text-[11px] font-bold text-slate-700 outline-none focus:ring-2 focus:ring-sky-500"
          >
            <option value="PR">PR Items Only</option>
            <option value="PO">PO Items Only</option>
            <option value="PR_PO">PR + PO Items</option>
          </select>
          <select
            value={statusScope}
            onChange={e => setStatusScope(e.target.value as 'active' | 'pending' | 'approved' | 'submitted_approved')}
            className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl text-[11px] font-bold text-slate-700 outline-none focus:ring-2 focus:ring-sky-500"
          >
            <option value="active">All Active (excl. Returned)</option>
            <option value="submitted_approved">Submitted &amp; Approved</option>
            <option value="pending">Pending Review Only</option>
            <option value="approved">Approved Only</option>
          </select>
          <div className="relative">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search item, unit, teacher..."
              className="pl-8 pr-3 py-1.5 bg-white border border-slate-200 rounded-xl text-[11px] outline-none focus:ring-2 focus:ring-sky-500 w-48"
            />
          </div>
          {items.length > 0 && (
            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer shadow-sm"
            >
              <FileSpreadsheet size={13} /> Export Excel
            </button>
          )}
        </div>
      </div>

      {/* Mini Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-100 border-b border-slate-100 bg-slate-50/50 text-xs">
        <div className="px-4 py-2.5">
          <div className="text-[10px] font-black uppercase tracking-wider text-slate-400">Unique Items</div>
          <div className="text-base font-black text-slate-900">{items.length}</div>
        </div>
        <div className="px-4 py-2.5">
          <div className="text-[10px] font-black uppercase tracking-wider text-sky-600">Total Qty (pc / units)</div>
          <div className="text-base font-black text-sky-700">{totalQtyAll.toLocaleString()}</div>
        </div>
        <div className="px-4 py-2.5">
          <div className="text-[10px] font-black uppercase tracking-wider text-slate-400">Forms Combined</div>
          <div className="text-base font-black text-slate-900">{matchedFormsCount}</div>
        </div>
        <div className="px-4 py-2.5">
          <div className="text-[10px] font-black uppercase tracking-wider text-emerald-600">Est. Total Cost</div>
          <div className="text-base font-black text-emerald-700 font-mono">{formatPHP(totalAmountAll)}</div>
        </div>
      </div>

      {/* Table */}
      {items.length === 0 ? (
        <div className="p-8 text-center text-xs text-slate-500">
          <Layers size={24} className="mx-auto text-slate-300 mb-2" />
          <p className="font-bold text-slate-600">No matching purchase items to consolidate yet.</p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            As teachers and staff submit Purchase Requests with the same item description and unit, quantities are automatically summed here.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-black uppercase tracking-wider text-slate-500">
                <th className="px-3 py-2.5 w-8"></th>
                <th className="px-4 py-2.5">Purchase Item</th>
                <th className="px-4 py-2.5">Category</th>
                <th className="px-4 py-2.5 text-center">Requests</th>
                <th className="px-4 py-2.5 text-right">Total Qty (Auto-Count)</th>
                <th className="px-4 py-2.5 text-right">Avg. Unit Cost</th>
                <th className="px-4 py-2.5 text-right">Total Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map(item => {
                const isExpanded = expandedKey === item.key;
                const unitText = formatUnitLabel(item.unit, item.totalQuantity);
                return (
                  <React.Fragment key={item.key}>
                    <tr
                      onClick={() => setExpandedKey(isExpanded ? null : item.key)}
                      className="hover:bg-sky-50/40 transition-colors cursor-pointer"
                    >
                      <td className="px-3 py-2.5 text-slate-400">
                        {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="font-bold text-slate-900">{item.description}</div>
                        <div className="text-[10px] text-slate-400 truncate max-w-md">
                          {item.sources.slice(0, 3).map(s => `${s.referenceNo}: ${s.quantity} ${formatUnitLabel(item.unit, s.quantity)}`).join(' • ')}
                          {item.sources.length > 3 ? ` • +${item.sources.length - 3} more` : ''}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-[11px] text-slate-600">{item.category}</td>
                      <td className="px-4 py-2.5 text-center">
                        <span className={`inline-flex items-center justify-center min-w-[24px] px-2 py-0.5 rounded-full text-[10px] font-black ${
                          item.requestCount > 1
                            ? 'bg-indigo-100 text-indigo-700 border border-indigo-200'
                            : 'bg-slate-100 text-slate-600'
                        }`}>
                          {item.requestCount}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-50 border border-sky-200 font-mono font-black text-sky-800">
                          {item.totalQuantity.toLocaleString()} {unitText}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-slate-600 whitespace-nowrap">
                        {formatPHP(item.avgUnitCost)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono font-black text-slate-900 whitespace-nowrap">
                        {formatPHP(item.totalAmount)}
                      </td>
                    </tr>
                    {isExpanded && (
                      <tr className="bg-slate-50/80">
                        <td colSpan={7} className="px-8 py-3">
                          <div className="text-[10px] font-black uppercase tracking-wider text-slate-500 mb-2">
                            Breakdown Across {item.sources.length} Line Item(s)
                          </div>
                          <div className="space-y-1.5">
                            {item.sources.map((src, idx) => {
                              const targetForm = formById.get(src.formId);
                              return (
                                <div
                                  key={`${src.formId}-${idx}`}
                                  className="flex flex-wrap items-center justify-between gap-2 bg-white border border-slate-200 rounded-xl px-3 py-2 text-[11px]"
                                >
                                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                                    <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 text-[9px] font-black uppercase">
                                      {src.formType}
                                    </span>
                                    {onOpenForm && targetForm ? (
                                      <button
                                        type="button"
                                        onClick={e => {
                                          e.stopPropagation();
                                          onOpenForm(targetForm);
                                        }}
                                        className="font-mono font-bold text-indigo-700 hover:underline flex items-center gap-1 cursor-pointer"
                                      >
                                        <FileText size={11} /> {src.referenceNo}
                                      </button>
                                    ) : (
                                      <span className="font-mono font-bold text-slate-800">{src.referenceNo}</span>
                                    )}
                                    <span className="text-slate-400">•</span>
                                    <span className="font-semibold text-slate-700 truncate">{src.requester}</span>
                                    <span className="text-slate-400">({src.date || 'No date'})</span>
                                    <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[9px] font-bold uppercase">
                                      {src.status}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-3 font-mono whitespace-nowrap">
                                    <span className="font-black text-sky-700">
                                      {src.quantity.toLocaleString()} {formatUnitLabel(item.unit, src.quantity)}
                                    </span>
                                    <span className="text-slate-400">@ {formatPHP(src.unitCost)}</span>
                                    <span className="font-bold text-slate-900">{formatPHP(src.amount)}</span>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
