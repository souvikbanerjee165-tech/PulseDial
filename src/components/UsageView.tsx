import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Cpu,
  DollarSign,
  PhoneCall,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { api } from '../lib/api';
import type {
  GeminiOperation,
  ProductId,
  UsageRates,
  UsageSummaryResponse,
} from '../types';

const RATES_STORAGE_KEY = 'pulsedial_usage_rates_v1';

const FALLBACK_RATES: UsageRates = {
  telnyxOutboundPerMin: 0.007,
  telnyxInboundPerMin: 0.0052,
  telnyxDemoBridgePerMin: 0.027,
  telnyxNumberMonthlyUsd: 1.0,
  geminiInputPer1M: 0.75,
  geminiOutputPer1M: 3.0,
};

const OPERATION_LABELS: Record<GeminiOperation, { label: string; desc: string }> = {
  parse_list: { label: 'Muse List Parse', desc: 'Markdown intake & auto-routing' },
  script: { label: 'Teleprompter Script', desc: 'Pre-call personalized opener & rebuttals' },
  analyze_call: { label: 'Audio Call Review', desc: 'Post-call Gemini recording coaching' },
  daily_debrief: { label: 'Daily Debrief', desc: 'End-of-day learnings & playbook updates' },
};

function loadSavedRates(): UsageRates {
  try {
    const raw = localStorage.getItem(RATES_STORAGE_KEY);
    if (!raw) return FALLBACK_RATES;
    return { ...FALLBACK_RATES, ...(JSON.parse(raw) as Partial<UsageRates>) };
  } catch {
    return FALLBACK_RATES;
  }
}

function formatUsd(val: number): string {
  if (!Number.isFinite(val) || val === 0) return '$0.00';
  if (Math.abs(val) < 0.01) return `$${val.toFixed(4)}`;
  return `$${val.toFixed(2)}`;
}

function formatDurationMMSS(totalSec: number): string {
  const s = Math.max(0, Math.round(totalSec));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatNumber(n: number): string {
  return Math.round(n).toLocaleString();
}

interface UsageViewProps {
  activeProduct: ProductId;
  activeProductLabel: string;
  ownedNumbersCount: number;
}

export function UsageView({
  activeProduct,
  activeProductLabel,
  ownedNumbersCount,
}: UsageViewProps) {
  const [range, setRange] = useState<'today' | '7d' | '30d' | 'all'>('30d');
  const [scope, setScope] = useState<'all' | 'active'>('all');
  const [includeDemo, setIncludeDemo] = useState(false);
  const [rates, setRates] = useState<UsageRates>(loadSavedRates);
  const [showRatesEditor, setShowRatesEditor] = useState(false);

  const [data, setData] = useState<UsageSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);

  const productFilter: ProductId | 'all' = scope === 'all' ? 'all' : activeProduct;

  const fetchUsage = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getUsage({
        range,
        productId: productFilter,
        includeDemo,
      });
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load usage metrics');
    } finally {
      setLoading(false);
    }
  }, [range, productFilter, includeDemo]);

  useEffect(() => {
    void fetchUsage();
  }, [fetchUsage]);

  const updateRate = (key: keyof UsageRates, raw: string) => {
    const num = Number(raw);
    if (!Number.isFinite(num) || num < 0) return;
    setRates((prev) => {
      const next = { ...prev, [key]: num };
      try {
        localStorage.setItem(RATES_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage error
      }
      return next;
    });
  };

  const resetRates = () => {
    const next = data?.rates || FALLBACK_RATES;
    setRates(next);
    try {
      localStorage.removeItem(RATES_STORAGE_KEY);
    } catch {
      // ignore storage error
    }
  };

  const handleClearGemini = async () => {
    if (!window.confirm('Reset all recorded Gemini token usage logs? Call logs and recordings will NOT be deleted.')) {
      return;
    }
    setClearing(true);
    try {
      await api.clearGeminiUsage();
      await fetchUsage();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to clear Gemini usage log');
    } finally {
      setClearing(false);
    }
  };

  // Recompute dollar estimates live using the user-editable rate card
  const computed = useMemo(() => {
    if (!data) return null;
    const outboundCost = data.telnyx.outboundBilledMinutes * rates.telnyxOutboundPerMin;
    const inboundCost = data.telnyx.inboundBilledMinutes * rates.telnyxInboundPerMin;
    const bridgeCost = data.telnyx.demoBridgeBilledMinutes * rates.telnyxDemoBridgePerMin;
    const totalTelnyxCallsUsd = outboundCost + inboundCost + bridgeCost;
    const numberLeaseMonthlyUsd = Math.max(0, ownedNumbersCount) * rates.telnyxNumberMonthlyUsd;

    const geminiInputCost = (data.gemini.inputTokens / 1_000_000) * rates.geminiInputPer1M;
    const geminiOutputCost = (data.gemini.outputTokens / 1_000_000) * rates.geminiOutputPer1M;
    const totalGeminiUsd = geminiInputCost + geminiOutputCost;

    const enamelTelnyxUsd = data.telnyx.byProduct.enamelsoft.billedMinutes * rates.telnyxOutboundPerMin;
    const bayTelnyxUsd = data.telnyx.byProduct.baydispatch.billedMinutes * rates.telnyxOutboundPerMin;

    const enamelGeminiUsd =
      (data.gemini.byProduct.enamelsoft.inputTokens / 1_000_000) * rates.geminiInputPer1M +
      (data.gemini.byProduct.enamelsoft.outputTokens / 1_000_000) * rates.geminiOutputPer1M;
    const bayGeminiUsd =
      (data.gemini.byProduct.baydispatch.inputTokens / 1_000_000) * rates.geminiInputPer1M +
      (data.gemini.byProduct.baydispatch.outputTokens / 1_000_000) * rates.geminiOutputPer1M;
    const autoGeminiUsd =
      (data.gemini.byProduct.auto.inputTokens / 1_000_000) * rates.geminiInputPer1M +
      (data.gemini.byProduct.auto.outputTokens / 1_000_000) * rates.geminiOutputPer1M;

    const enamelTotal = enamelTelnyxUsd + enamelGeminiUsd;
    const bayTotal = bayTelnyxUsd + bayGeminiUsd;

    return {
      outboundCost,
      inboundCost,
      bridgeCost,
      totalTelnyxCallsUsd,
      numberLeaseMonthlyUsd,
      geminiInputCost,
      geminiOutputCost,
      totalGeminiUsd,
      combinedUsd: totalTelnyxCallsUsd + totalGeminiUsd,
      enamelTotal,
      bayTotal,
      autoGeminiUsd,
    };
  }, [data, rates, ownedNumbersCount]);

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 pb-20 space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            <span>Usage &amp; Costs</span>
          </h1>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            Real Gemini token counts &amp; estimated Telnyx US voice charges (60s billing increments).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowRatesEditor((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition ${
              showRatesEditor
                ? 'bg-emerald-600 text-white border-emerald-600'
                : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:bg-[var(--bg-subtle)]'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>US Rate Card</span>
          </button>
          <button
            type="button"
            onClick={() => void fetchUsage()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-subtle)] hover:bg-[var(--bg-subtle)] transition disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Filters Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
        <div className="flex flex-wrap items-center gap-1.5">
          {([
            ['today', 'Today'],
            ['7d', '7 Days'],
            ['30d', '30 Days'],
            ['all', 'All Time'],
          ] as const).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setRange(val)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                range === val
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex p-0.5 rounded-lg bg-[var(--bg-subtle)]">
            <button
              type="button"
              onClick={() => setScope('all')}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition ${
                scope === 'all'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                  : 'text-[var(--text-muted)]'
              }`}
            >
              All Products
            </button>
            <button
              type="button"
              onClick={() => setScope('active')}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition ${
                scope === 'active'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                  : 'text-[var(--text-muted)]'
              }`}
            >
              {activeProductLabel} Only
            </button>
          </div>

          <label className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)] cursor-pointer select-none px-2">
            <input
              type="checkbox"
              checked={includeDemo}
              onChange={(e) => setIncludeDemo(e.target.checked)}
              className="rounded border-[var(--border-subtle)] accent-emerald-600"
            />
            <span>Include Demo Calls</span>
          </label>
        </div>
      </div>

      {/* Editable Local US Rate Card */}
      {showRatesEditor && (
        <div className="p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold">Editable Estimate Rates (Saved Locally)</h2>
              <p className="text-[11px] text-[var(--text-muted)]">
                Adjust to match your Telnyx tariff or Gemini pricing. Totals update immediately.
              </p>
            </div>
            <button
              type="button"
              onClick={resetRates}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset Defaults</span>
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-[var(--text-muted)]">Telnyx Outbound ($/min)</span>
              <input
                type="number"
                step="0.0005"
                min="0"
                value={rates.telnyxOutboundPerMin}
                onChange={(e) => updateRate('telnyxOutboundPerMin', e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-subtle)] font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[var(--text-muted)]">Telnyx Inbound ($/min)</span>
              <input
                type="number"
                step="0.0005"
                min="0"
                value={rates.telnyxInboundPerMin}
                onChange={(e) => updateRate('telnyxInboundPerMin', e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-subtle)] font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[var(--text-muted)]">3-Way AI Bridge ($/min)</span>
              <input
                type="number"
                step="0.001"
                min="0"
                value={rates.telnyxDemoBridgePerMin}
                onChange={(e) => updateRate('telnyxDemoBridgePerMin', e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-subtle)] font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[var(--text-muted)]">Number Lease ($/mo ea)</span>
              <input
                type="number"
                step="0.1"
                min="0"
                value={rates.telnyxNumberMonthlyUsd}
                onChange={(e) => updateRate('telnyxNumberMonthlyUsd', e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-subtle)] font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[var(--text-muted)]">Gemini Input ($/1M tok)</span>
              <input
                type="number"
                step="0.05"
                min="0"
                value={rates.geminiInputPer1M}
                onChange={(e) => updateRate('geminiInputPer1M', e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-subtle)] font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[var(--text-muted)]">Gemini Output ($/1M tok)</span>
              <input
                type="number"
                step="0.05"
                min="0"
                value={rates.geminiOutputPer1M}
                onChange={(e) => updateRate('geminiOutputPer1M', e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-subtle)] font-mono"
              />
            </label>
          </div>
        </div>
      )}

      {error && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-600 dark:text-rose-400">
          {error}
        </div>
      )}

      {loading && !data && (
        <div className="p-8 text-center text-sm text-[var(--text-muted)]">Loading usage data…</div>
      )}

      {data && computed && (
        <>
          {/* 4 KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
              <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                <span>Total Est. Spend</span>
                <DollarSign className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              </div>
              <div className="text-2xl font-semibold tabular-nums mt-1.5">
                {formatUsd(computed.combinedUsd)}
              </div>
              <div className="text-[11px] text-[var(--text-muted)] mt-1">
                Voice + Gemini usage{ownedNumbersCount > 0 ? ` (+ ~${formatUsd(computed.numberLeaseMonthlyUsd)}/mo numbers)` : ''}
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
              <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                <span>Telnyx Voice Est.</span>
                <PhoneCall className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              </div>
              <div className="text-2xl font-semibold tabular-nums mt-1.5">
                {formatUsd(computed.totalTelnyxCallsUsd)}
              </div>
              <div className="text-[11px] text-[var(--text-muted)] mt-1">
                {formatDurationMMSS(data.telnyx.connectedSeconds)} talked · {data.telnyx.billedMinutes} billed min
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
              <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                <span>Gemini Tokens Used</span>
                <Cpu className="w-4 h-4 text-violet-600 dark:text-violet-400" />
              </div>
              <div className="text-2xl font-semibold tabular-nums mt-1.5">
                {formatNumber(data.gemini.totalTokens)}
              </div>
              <div className="text-[11px] text-[var(--text-muted)] mt-1">
                {formatUsd(computed.totalGeminiUsd)} est. · {data.gemini.totalRequests} requests
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
              <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                <span>Product Split</span>
                <BarChart3 className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              </div>
              <div className="mt-2 space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
                    <span className="w-2 h-2 rounded-full bg-emerald-500" />
                    EnamelSoft
                  </span>
                  <span className="font-mono font-semibold tabular-nums">{formatUsd(computed.enamelTotal)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
                    <span className="w-2 h-2 rounded-full bg-indigo-500" />
                    BayDispatch
                  </span>
                  <span className="font-mono font-semibold tabular-nums">{formatUsd(computed.bayTotal)}</span>
                </div>
                {data.gemini.byProduct.auto.requests > 0 && (
                  <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                    <span>Auto-route intake</span>
                    <span className="font-mono tabular-nums">{formatUsd(computed.autoGeminiUsd)}</span>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Telnyx US Voice Breakdown */}
          <div className="p-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold">Telnyx US Voice Breakdown</h2>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Estimated from connected call seconds rounded up to 60-second US billing increments.
                </p>
              </div>
              <div className="text-xs font-mono text-[var(--text-secondary)] bg-[var(--bg-subtle)] px-2.5 py-1 rounded-lg">
                {data.telnyx.connectedCalls}/{data.telnyx.totalCalls} connected
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 rounded-xl bg-[var(--bg-subtle)]">
                <div className="text-[11px] text-[var(--text-muted)]">Connected Time</div>
                <div className="text-lg font-semibold font-mono tabular-nums mt-0.5">
                  {formatDurationMMSS(data.telnyx.connectedSeconds)}
                </div>
                <div className="text-[10px] text-[var(--text-muted)]">
                  {formatNumber(data.telnyx.connectedSeconds)} sec
                </div>
              </div>
              <div className="p-3 rounded-xl bg-[var(--bg-subtle)]">
                <div className="text-[11px] text-[var(--text-muted)]">Exact Minutes</div>
                <div className="text-lg font-semibold font-mono tabular-nums mt-0.5">
                  {data.telnyx.exactMinutes.toFixed(2)}
                </div>
                <div className="text-[10px] text-[var(--text-muted)]">Raw call duration</div>
              </div>
              <div className="p-3 rounded-xl bg-[var(--bg-subtle)]">
                <div className="text-[11px] text-[var(--text-muted)]">Billed Minutes</div>
                <div className="text-lg font-semibold font-mono tabular-nums mt-0.5">
                  {data.telnyx.billedMinutes}
                </div>
                <div className="text-[10px] text-[var(--text-muted)]">60s increment ceiling</div>
              </div>
              <div className="p-3 rounded-xl bg-[var(--bg-subtle)]">
                <div className="text-[11px] text-[var(--text-muted)]">Monthly Numbers</div>
                <div className="text-lg font-semibold font-mono tabular-nums mt-0.5">
                  ~{formatUsd(computed.numberLeaseMonthlyUsd)}/mo
                </div>
                <div className="text-[10px] text-[var(--text-muted)]">
                  {ownedNumbersCount} owned × ${rates.telnyxNumberMonthlyUsd.toFixed(2)}
                </div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-[var(--text-muted)] border-b border-[var(--border-subtle)]">
                    <th className="py-2 pr-3 font-medium">Call Type</th>
                    <th className="py-2 px-3 font-medium text-right">Billed Min</th>
                    <th className="py-2 px-3 font-medium text-right">Est. Rate</th>
                    <th className="py-2 pl-3 font-medium text-right">Est. Cost</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  <tr>
                    <td className="py-2.5 pr-3">Outbound US Voice</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {data.telnyx.outboundBilledMinutes}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-[var(--text-muted)]">
                      ${rates.telnyxOutboundPerMin.toFixed(4)}/min
                    </td>
                    <td className="py-2.5 pl-3 text-right font-mono font-medium tabular-nums">
                      {formatUsd(computed.outboundCost)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-3">Inbound US Voice</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {data.telnyx.inboundBilledMinutes}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-[var(--text-muted)]">
                      ${rates.telnyxInboundPerMin.toFixed(4)}/min
                    </td>
                    <td className="py-2.5 pl-3 text-right font-mono font-medium tabular-nums">
                      {formatUsd(computed.inboundCost)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-3">3-Way AI Demo Bridge</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {data.telnyx.demoBridgeBilledMinutes}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-[var(--text-muted)]">
                      ${rates.telnyxDemoBridgePerMin.toFixed(4)}/min
                    </td>
                    <td className="py-2.5 pl-3 text-right font-mono font-medium tabular-nums">
                      {formatUsd(computed.bridgeCost)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="text-[11px] text-[var(--text-muted)] bg-[var(--bg-subtle)] rounded-xl p-3">
              Rough estimate only — actual Telnyx invoices vary slightly by carrier termination, taxes/USF fees, STIR/SHAKEN, recording storage, and monthly DID renewals.
            </div>
          </div>

          {/* Gemini Token Breakdown */}
          <div className="p-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold">Gemini API Token Usage</h2>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Actual <code className="font-mono">usageMetadata</code> counts captured on every server request.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleClearGemini()}
                disabled={clearing || data.gemini.totalRequests === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-rose-600 dark:text-rose-400 bg-rose-500/10 hover:bg-rose-500/15 transition disabled:opacity-40"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{clearing ? 'Clearing…' : 'Reset Token Log'}</span>
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 rounded-xl bg-[var(--bg-subtle)]">
                <div className="text-[11px] text-[var(--text-muted)]">Input Tokens</div>
                <div className="text-lg font-semibold font-mono tabular-nums mt-0.5">
                  {formatNumber(data.gemini.inputTokens)}
                </div>
                <div className="text-[10px] text-[var(--text-muted)]">{formatUsd(computed.geminiInputCost)} est.</div>
              </div>
              <div className="p-3 rounded-xl bg-[var(--bg-subtle)]">
                <div className="text-[11px] text-[var(--text-muted)]">Output Tokens</div>
                <div className="text-lg font-semibold font-mono tabular-nums mt-0.5">
                  {formatNumber(data.gemini.outputTokens)}
                </div>
                <div className="text-[10px] text-[var(--text-muted)]">{formatUsd(computed.geminiOutputCost)} est.</div>
              </div>
              <div className="p-3 rounded-xl bg-[var(--bg-subtle)]">
                <div className="text-[11px] text-[var(--text-muted)]">Total Tokens</div>
                <div className="text-lg font-semibold font-mono tabular-nums mt-0.5">
                  {formatNumber(data.gemini.totalTokens)}
                </div>
                <div className="text-[10px] text-[var(--text-muted)]">{data.gemini.totalRequests} API calls</div>
              </div>
              <div className="p-3 rounded-xl bg-[var(--bg-subtle)]">
                <div className="text-[11px] text-[var(--text-muted)]">Audio Reviews</div>
                <div className="text-lg font-semibold font-mono tabular-nums mt-0.5">
                  {data.gemini.audioRequests}
                </div>
                <div className="text-[10px] text-[var(--text-muted)]">Multimodal audio calls</div>
              </div>
            </div>

            {/* By Operation */}
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-[var(--text-muted)] border-b border-[var(--border-subtle)]">
                    <th className="py-2 pr-3 font-medium">Operation</th>
                    <th className="py-2 px-3 font-medium text-right">Requests</th>
                    <th className="py-2 px-3 font-medium text-right">Input</th>
                    <th className="py-2 px-3 font-medium text-right">Output</th>
                    <th className="py-2 px-3 font-medium text-right">Total</th>
                    <th className="py-2 pl-3 font-medium text-right">Est. Cost</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {(['parse_list', 'script', 'analyze_call', 'daily_debrief'] as GeminiOperation[]).map((op) => {
                    const row = data.gemini.byOperation[op];
                    const rowCost =
                      (row.inputTokens / 1_000_000) * rates.geminiInputPer1M +
                      (row.outputTokens / 1_000_000) * rates.geminiOutputPer1M;
                    return (
                      <tr key={op}>
                        <td className="py-2.5 pr-3">
                          <div className="font-medium">{OPERATION_LABELS[op].label}</div>
                          <div className="text-[10px] text-[var(--text-muted)]">{OPERATION_LABELS[op].desc}</div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">{row.requests}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[var(--text-muted)]">
                          {formatNumber(row.inputTokens)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[var(--text-muted)]">
                          {formatNumber(row.outputTokens)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium">
                          {formatNumber(row.totalTokens)}
                        </td>
                        <td className="py-2.5 pl-3 text-right font-mono tabular-nums font-medium">
                          {formatUsd(rowCost)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Recent Requests */}
            <div className="space-y-2 pt-2">
              <h3 className="text-xs font-semibold text-[var(--text-secondary)]">
                Recent Gemini Requests (latest {data.gemini.recentEvents.length})
              </h3>
              {data.gemini.recentEvents.length === 0 ? (
                <div className="p-4 rounded-xl bg-[var(--bg-subtle)] text-xs text-[var(--text-muted)] text-center">
                  No Gemini API token events recorded in this timeframe yet. Generate a teleprompter script, parse a Muse list, or analyze a call recording to start tracking.
                </div>
              ) : (
                <div className="overflow-x-auto border border-[var(--border-subtle)] rounded-xl">
                  <table className="w-full text-[11px]">
                    <thead className="bg-[var(--bg-subtle)] text-[var(--text-muted)]">
                      <tr className="text-left">
                        <th className="py-2 px-3 font-medium">Time</th>
                        <th className="py-2 px-3 font-medium">Product</th>
                        <th className="py-2 px-3 font-medium">Operation</th>
                        <th className="py-2 px-3 font-medium text-right">In / Out</th>
                        <th className="py-2 px-3 font-medium text-right">Total</th>
                        <th className="py-2 px-3 font-medium text-right">Est.</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {data.gemini.recentEvents.map((ev) => {
                        const evCost =
                          (ev.inputTokens / 1_000_000) * rates.geminiInputPer1M +
                          (ev.outputTokens / 1_000_000) * rates.geminiOutputPer1M;
                        const pidBadge =
                          ev.productId === 'baydispatch'
                            ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400'
                            : ev.productId === 'enamelsoft'
                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                            : 'bg-violet-500/15 text-violet-600 dark:text-violet-400';
                        return (
                          <tr key={ev.id}>
                            <td className="py-2 px-3 font-mono text-[var(--text-muted)] whitespace-nowrap">
                              {new Date(ev.createdAt).toLocaleString([], {
                                month: 'short',
                                day: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </td>
                            <td className="py-2 px-3">
                              <span className={`px-1.5 py-0.5 rounded-md font-medium ${pidBadge}`}>
                                {ev.productId === 'baydispatch'
                                  ? 'BayDispatch'
                                  : ev.productId === 'enamelsoft'
                                  ? 'EnamelSoft'
                                  : 'Auto'}
                              </span>
                            </td>
                            <td className="py-2 px-3 whitespace-nowrap">
                              {OPERATION_LABELS[ev.operation]?.label || ev.operation}
                              {ev.hasAudio ? ' (audio)' : ''}
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums text-[var(--text-muted)] whitespace-nowrap">
                              {formatNumber(ev.inputTokens)} / {formatNumber(ev.outputTokens)}
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums font-medium">
                              {formatNumber(ev.totalTokens)}
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums">
                              {formatUsd(evCost)}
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
        </>
      )}
    </div>
  );
}
