"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  dayMs,
  formatAxisUsd,
  formatLongDay,
  formatShortDay,
  niceTicks,
  unionDays,
  valueAt,
} from "~/utils/chart";
import { formatUsd, type HistoryPoint } from "~/utils/price";

export interface ChartSeries {
  key: string;
  label: string;
  /** Line color. Text never uses it; the legend and table carry the name. */
  color: string;
  points: HistoryPoint[];
}

/**
 * Series colors, validated for color blindness and contrast on both the
 * light (white) and dark (gray-900) page. Always used in this order.
 */
export const SERIES_COLORS = ["#338ced", "#e76624", "#00a888"] as const;

const HEIGHT = 200;
const PAD = { top: 12, right: 16, bottom: 28, left: 56 };

/**
 * A line chart of dollar values by day, with a hover crosshair and a table
 * view. `step` draws each value flat until the next one, for prices that are
 * only stored on the days they moved.
 */
export default function PriceChart({
  title,
  series,
  step = false,
  note,
}: {
  /** Names the chart for screen readers and the table caption. */
  title: string;
  series: ChartSeries[];
  step?: boolean;
  /** A line under the chart, like when the history starts. */
  note?: ReactNode;
}) {
  const shown = series.filter((s) => s.points.length > 0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  const [hoverDay, setHoverDay] = useState<string | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.max(240, Math.round(entry.contentRect.width)));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const days = useMemo(() => unionDays(shown.map((s) => s.points)), [shown]);
  const values = shown.flatMap((s) => s.points.map((p) => p.cents));
  const ticks = niceTicks(Math.min(...values), Math.max(...values));
  const yMin = ticks[0] ?? 0;
  const yMax = ticks[ticks.length - 1] ?? 1;

  if (shown.length === 0 || days.length === 0) return null;

  const firstMs = dayMs(days[0]!);
  const lastMs = dayMs(days[days.length - 1]!);
  const plotW = width - PAD.left - PAD.right;
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const x = (day: string) =>
    lastMs === firstMs ? PAD.left + plotW / 2 : PAD.left + ((dayMs(day) - firstMs) / (lastMs - firstMs)) * plotW;
  const y = (cents: number) => PAD.top + plotH - ((cents - yMin) / (yMax - yMin || 1)) * plotH;

  function path(points: HistoryPoint[]) {
    let d = "";
    points.forEach((point, index) => {
      const px = x(point.day).toFixed(1);
      const py = y(point.cents).toFixed(1);
      if (index === 0) d += `M${px},${py}`;
      else if (step) d += `H${px}V${py}`;
      else d += `L${px},${py}`;
    });
    return d;
  }

  function onPointer(clientX: number, rect: DOMRect) {
    const at = ((clientX - rect.left) / rect.width) * width;
    let best = days[0]!;
    for (const day of days) if (Math.abs(x(day) - at) < Math.abs(x(best) - at)) best = day;
    setHoverDay(best);
  }

  const hoverX = hoverDay ? x(hoverDay) : null;
  const xLabels = days.length === 1 ? [days[0]!] : [days[0]!, days[days.length - 1]!];
  const latest = shown.map((s) => `${s.label} ${formatUsd(s.points[s.points.length - 1]!.cents)}`).join(", ");
  const summary = `${title}: ${days.length === 1 ? formatLongDay(days[0]!) : `${formatLongDay(days[0]!)} to ${formatLongDay(days[days.length - 1]!)}`}. Latest: ${latest}.`;

  return (
    <div className="flex flex-col gap-2">
      {shown.length > 1 && (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-gray-700 dark:text-gray-300" aria-hidden="true">
          {shown.map((s) => (
            <li key={s.key} className="flex items-center gap-2">
              <span className="inline-block h-0.5 w-4 rounded" style={{ backgroundColor: s.color }} />
              {s.label}
            </li>
          ))}
        </ul>
      )}
      <div ref={wrapRef} className="relative w-full">
        <svg
          role="img"
          aria-label={summary}
          width="100%"
          height={HEIGHT}
          viewBox={`0 0 ${width} ${HEIGHT}`}
          className="block touch-none select-none"
          onPointerMove={(e) => onPointer(e.clientX, e.currentTarget.getBoundingClientRect())}
          onPointerDown={(e) => onPointer(e.clientX, e.currentTarget.getBoundingClientRect())}
          onPointerLeave={() => setHoverDay(null)}
        >
          {ticks.map((tick) => (
            <g key={tick}>
              <line x1={PAD.left} x2={width - PAD.right} y1={y(tick)} y2={y(tick)} className="stroke-gray-200 dark:stroke-gray-800" strokeWidth={1} />
              <text x={PAD.left - 8} y={y(tick)} dy="0.32em" textAnchor="end" fontSize={12} className="fill-gray-500 dark:fill-gray-400">
                {formatAxisUsd(tick)}
              </text>
            </g>
          ))}
          {xLabels.map((day, index) => (
            <text
              key={day}
              x={x(day)}
              y={HEIGHT - 8}
              textAnchor={xLabels.length === 1 ? "middle" : index === 0 ? "start" : "end"}
              fontSize={12}
              className="fill-gray-500 dark:fill-gray-400"
            >
              {formatShortDay(day)}
            </text>
          ))}
          {shown.map((s) =>
            s.points.length > 1 ? (
              <path
                key={s.key}
                d={path(s.points)}
                fill="none"
                stroke={s.color}
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            ) : null,
          )}
          {/* The newest point of each series gets a dot, so a one-day history still shows. */}
          {shown.map((s) => {
            const last = s.points[s.points.length - 1]!;
            return (
              <circle
                key={`${s.key}-last`}
                cx={x(last.day)}
                cy={y(last.cents)}
                r={4}
                fill={s.color}
                className="stroke-white dark:stroke-gray-900"
                strokeWidth={2}
              />
            );
          })}
          {hoverDay && hoverX !== null && (
            <g pointerEvents="none">
              <line x1={hoverX} x2={hoverX} y1={PAD.top} y2={PAD.top + plotH} className="stroke-gray-400 dark:stroke-gray-500" strokeWidth={1} />
              {shown.map((s) => {
                const value = valueAt(s.points, hoverDay, step);
                return value === null ? null : (
                  <circle
                    key={s.key}
                    cx={hoverX}
                    cy={y(value)}
                    r={4}
                    fill={s.color}
                    className="stroke-white dark:stroke-gray-900"
                    strokeWidth={2}
                  />
                );
              })}
            </g>
          )}
        </svg>
        {hoverDay && hoverX !== null && (
          <div
            className="pointer-events-none absolute top-0 z-10 rounded border border-gray-300 bg-white px-2 py-1 text-xs shadow dark:border-gray-700 dark:bg-gray-950"
            style={
              hoverX > width / 2
                ? { right: `${((width - hoverX + 8) / width) * 100}%` }
                : { left: `${((hoverX + 8) / width) * 100}%` }
            }
            role="presentation"
          >
            <p className="font-semibold">{formatLongDay(hoverDay)}</p>
            {shown.map((s) => {
              const value = valueAt(s.points, hoverDay, step);
              return (
                <p key={s.key} className="flex items-center gap-2 whitespace-nowrap">
                  <span className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: s.color }} />
                  {shown.length > 1 && <span className="text-gray-500 dark:text-gray-400">{s.label}</span>}
                  <span>{value === null ? "no price" : formatUsd(value)}</span>
                </p>
              );
            })}
          </div>
        )}
      </div>
      {note && <p className="text-sm text-gray-500 dark:text-gray-400">{note}</p>}
      <details className="text-sm">
        <summary className="cursor-pointer text-gray-500 hover:text-pink-600 dark:text-gray-400 dark:hover:text-pink-300">Show as a table</summary>
        <div className="max-h-64 overflow-y-auto">
          <table className="mt-2 w-full text-left">
            <caption className="sr-only">{title}</caption>
            <thead className="text-gray-500 dark:text-gray-400">
              <tr>
                <th scope="col" className="py-1 pr-4 font-normal">
                  Day
                </th>
                {shown.map((s) => (
                  <th key={s.key} scope="col" className="py-1 pr-4 font-normal">
                    {s.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...days].reverse().map((day) => (
                <tr key={day} className="border-t border-gray-200 dark:border-gray-800">
                  <td className="py-1 pr-4">{formatLongDay(day)}</td>
                  {shown.map((s) => {
                    const value = valueAt(s.points, day, step);
                    return (
                      <td key={s.key} className="py-1 pr-4">
                        {value === null ? "-" : formatUsd(value)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
