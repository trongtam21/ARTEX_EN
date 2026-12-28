"use client";

import * as React from "react";

import { GlobeIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { sseUrl } from "@/lib/api";
import { MOCK } from "@/lib/mock/enabled";
import type { LogLine } from "@/lib/types";
import { cn } from "@/lib/utils";

// ── IP Log ──────────────────────────────────────────────────────────────────

const IP_PROVIDERS = [
  {
    name: "ipinfo.io",
    url: "https://ipinfo.io/json",
    parse: (d: Record<string, string>) => ({ ip: d.ip, country: d.country, city: d.city || d.region || "?" }),
  },
  {
    name: "ipapi.co",
    url: "https://ipapi.co/json/",
    parse: (d: Record<string, string>) => ({ ip: d.ip, country: d.country_code, city: d.city || d.region || "?" }),
  },
  {
    name: "ipwho.is",
    url: "https://ipwho.is/",
    parse: (d: Record<string, string>) => ({ ip: d.ip, country: d.country_code, city: d.city || d.region || "?" }),
  },
];

interface IpEntry {
  ip: string;
  country: string;
  city: string;
  source: string;
  startTime: string;
  endTime: string;
}

function fmtHM(d: Date) {
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function fmtDate(d: Date) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function useIpLog(intervalMs = 10 * 60 * 1000) {
  const [entries, setEntries] = React.useState<IpEntry[]>([]);
  const [checking, setChecking] = React.useState(false);

  const check = React.useCallback(async () => {
    setChecking(true);
    let result: { ip: string; country: string; city: string; source: string } | null = null;
    for (const p of IP_PROVIDERS) {
      try {
        const res = await fetch(p.url, { signal: AbortSignal.timeout(8000) });
        if (!res.ok) continue;
        const data = await res.json();
        const parsed = p.parse(data);
        if (parsed.ip) {
          result = { ...parsed, source: p.name };
          break;
        }
      } catch {
        /* try next */
      }
    }
    setChecking(false);
    if (!result) return;

    const now = new Date();
    const timeStr = fmtHM(now);
    const dateStr = fmtDate(now);
    const fullTime = `${dateStr} ${timeStr}`;

    const MAX_AGE_MS = 45 * 24 * 60 * 60 * 1000;

    setEntries((prev) => {
      const cutoff = Date.now() - MAX_AGE_MS;
      const pruned = prev.filter((e) => new Date(e.startTime).getTime() >= cutoff);

      if (pruned.length > 0 && pruned[0].ip === result.ip) {
        const updated = [...pruned];
        updated[0] = { ...updated[0], endTime: fullTime };
        return updated;
      }
      return [
        { ip: result.ip, country: result.country, city: result.city, source: result.source, startTime: fullTime, endTime: fullTime },
        ...pruned,
      ].slice(0, 200);
    });
  }, []);

  React.useEffect(() => {
    void check();
    const t = setInterval(check, intervalMs);
    return () => clearInterval(t);
  }, [check, intervalMs]);

  return { entries, checking, checkNow: check };
}

// Mock demo: provide sample logs when backend SSE is unavailable.
const MOCK_LOGS: LogLine[] = [
  {
    seq: 1,
    ts: "2026-07-26T03:55:00Z",
    level: "info",
    tag: "engine",
    text: "ARTEX v0.1.0 backend listening on :8787 (workers=3)",
  },
  {
    seq: 2,
    ts: "2026-07-26T03:55:01Z",
    level: "info",
    tag: "config",
    text: "LLM configured from DB: anthropic / claude-opus-4-8",
  },
  {
    seq: 3,
    ts: "2026-07-26T03:56:10Z",
    level: "info",
    tag: "planner",
    text: "task t-acme-web: planning round 3, generated intent i-4",
  },
  {
    seq: 4,
    ts: "2026-07-26T03:57:00Z",
    level: "warn",
    tag: "guard",
    text: "block bash: target out.evil.example is outside the scope",
  },
  {
    seq: 5,
    ts: "2026-07-26T03:57:30Z",
    level: "info",
    tag: "work#1",
    text: "report_finding: Default Credentials (high) saved to the database",
  },
  {
    seq: 6,
    ts: "2026-07-26T03:58:20Z",
    level: "error",
    tag: "work#3",
    text: "intercept: mysqldump matched a destructive rule; waiting for manual approval",
  },
];

const levelTone: Record<LogLine["level"], string> = {
  info: "text-foreground/80",
  warn: "text-amber-600 dark:text-amber-400",
  error: "text-red-600 dark:text-red-400",
};
const levelDot: Record<LogLine["level"], string> = {
  info: "bg-muted-foreground/40",
  warn: "bg-amber-500",
  error: "bg-red-500",
};

function fmtTime(ts: string) {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

export default function LogsPage() {
  const [lines, setLines] = React.useState<LogLine[]>([]);
  const [q, setQ] = React.useState("");
  const [level, setLevel] = React.useState<"all" | LogLine["level"]>("all");
  const [paused, setPaused] = React.useState(false);
  const [loadingHistory, setLoadingHistory] = React.useState(false);
  const [hasMore, setHasMore] = React.useState(false);
  const bottom = React.useRef<HTMLDivElement>(null);
  const stick = React.useRef(true);
  const pausedRef = React.useRef(false);
  pausedRef.current = paused;

  const { entries: ipEntries, checking: ipChecking, checkNow: ipCheckNow } = useIpLog();

  // Minimum db_id seen — used as the cursor for loading older history.
  const minDbId = React.useMemo(() => {
    let min = 0;
    for (const l of lines) {
      if (l.db_id && (min === 0 || l.db_id < min)) min = l.db_id;
    }
    return min;
  }, [lines]);

  // Live tail via SSE. on connect, replays whatever is in the ring (includes
  // DB-restored history from the last 100 rows written before restart).
  React.useEffect(() => {
    if (MOCK) {
      setLines(MOCK_LOGS);
      return;
    }
    const es = new EventSource(sseUrl("/api/logs/stream?since=0"));
    es.onmessage = (e) => {
      if (pausedRef.current) return;
      try {
        const l = JSON.parse(e.data) as LogLine;
        setLines((prev) => (prev.some((x) => x.seq === l.seq) ? prev : [...prev, l].slice(-3000)));
      } catch {
        /* ignore malformed frame */
      }
    };
    return () => es.close();
  }, []);

  // Mark "has more" once we have any db_id in view.
  React.useEffect(() => {
    if (minDbId > 1) setHasMore(true);
  }, [minDbId]);

  async function loadOlderHistory() {
    if (loadingHistory) return;
    setLoadingHistory(true);
    try {
      const params = minDbId > 0 ? `?before=${minDbId}&limit=200` : `?limit=200`;
      const res = await fetch(`/api/logs/history${params}`);
      if (!res.ok) return;
      const data = (await res.json()) as { items: LogLine[]; has_more: boolean };
      if (data.items?.length) {
        // Assign synthetic seq numbers below current minimum to keep dedup working.
        setLines((prev) => {
          const minSeq = prev.reduce((m, l) => Math.min(m, l.seq ?? 0), 0);
          const older = data.items.map((l, i) => ({
            ...l,
            seq: minSeq - data.items.length + i,
          }));
          // Prepend, dedup by db_id, cap at 5000.
          const merged = [...older, ...prev];
          const seen = new Set<number>();
          const deduped = merged.filter((l) => {
            if (!l.db_id) return true;
            if (seen.has(l.db_id)) return false;
            seen.add(l.db_id);
            return true;
          });
          return deduped.slice(-5000);
        });
      }
      setHasMore(data.has_more ?? false);
    } finally {
      setLoadingHistory(false);
    }
  }

  const filtered = React.useMemo(() => {
    const needle = q.trim().toLowerCase();
    return lines.filter(
      (l) =>
        (level === "all" || l.level === level) &&
        (!needle || l.text.toLowerCase().includes(needle) || l.tag.toLowerCase().includes(needle)),
    );
  }, [lines, q, level]);

  React.useEffect(() => {
    if (stick.current && !paused) bottom.current?.scrollIntoView();
  }, [paused]);

  const counts = React.useMemo(() => {
    let warn = 0,
      error = 0;
    for (const l of lines) {
      if (l.level === "warn") warn++;
      else if (l.level === "error") error++;
    }
    return { warn, error, total: lines.length };
  }, [lines]);

  return (
    <div className="flex flex-1 flex-col gap-3">
      <div>
        <h1 className="font-semibold text-xl tracking-tight">System logs</h1>
        <p className="text-muted-foreground text-sm">
          Real-time backend log stream (planner / worker / database / traffic …)
        </p>
      </div>
      <div className="flex flex-1 flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Input
            placeholder="Filter (text / tag)…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="h-8 max-w-xs"
          />
          <div className="flex gap-1">
            {(["all", "info", "warn", "error"] as const).map((lv) => (
              <Button
                key={lv}
                size="sm"
                variant={level === lv ? "default" : "outline"}
                className="h-8"
                onClick={() => setLevel(lv)}
              >
                {lv === "all" ? "All" : lv}
              </Button>
            ))}
          </div>
          <Button
            size="sm"
            variant={paused ? "default" : "outline"}
            className="h-8"
            onClick={() => setPaused((p) => !p)}
          >
            {paused ? "Paused" : "Pause"}
          </Button>
          <Button size="sm" variant="outline" className="h-8" onClick={() => setLines([])}>
            Clear
          </Button>
          <span className="ml-auto text-muted-foreground text-xs">
            {counts.total} lines · <span className="text-amber-600 dark:text-amber-400">{counts.warn} warnings</span> ·{" "}
            <span className="text-red-600 dark:text-red-400">{counts.error} errors</span>
          </span>
        </div>

        <div
          onScroll={(e) => {
            const el = e.currentTarget;
            stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
          }}
          className="h-[calc(100vh-14rem)] overflow-auto rounded-lg border bg-card p-2 font-mono text-xs leading-relaxed"
        >
          {hasMore && (
            <div className="flex justify-center py-2">
              <Button
                size="sm"
                variant="outline"
                className="h-7 text-xs"
                disabled={loadingHistory}
                onClick={loadOlderHistory}
              >
                {loadingHistory ? "Loading…" : "Load older logs"}
              </Button>
            </div>
          )}
          {filtered.length === 0 ? (
            <p className="py-10 text-center text-muted-foreground">No logs available.</p>
          ) : (
            filtered.map((l) => {
              const body =
                l.tag && l.text.startsWith(`[${l.tag}]`) ? l.text.slice(l.tag.length + 2).trimStart() : l.text;
              return (
                <div key={l.seq} className="flex items-start gap-2 px-1 py-0.5 hover:bg-muted/40">
                  <span className={cn("mt-1.5 size-1.5 shrink-0 rounded-full", levelDot[l.level])} />
                  <span className="shrink-0 text-muted-foreground tabular-nums">{fmtTime(l.ts)}</span>
                  {l.tag && (
                    <span className="shrink-0 rounded bg-muted px-1 text-[10px] text-foreground/70">{l.tag}</span>
                  )}
                  <span className={cn("min-w-0 whitespace-pre-wrap break-words", levelTone[l.level])}>{body}</span>
                </div>
              );
            })
          )}
          <div ref={bottom} />
        </div>
      </div>

      {/* ── IP Logs ── */}
      <Card className="p-4">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-1.5 font-semibold text-sm">
            <GlobeIcon className="size-4 text-muted-foreground" />
            IP Logs
            <span className="ml-1 font-normal text-[10px] text-muted-foreground">
              Auto-check every 10 min
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[10px] text-muted-foreground">{ipEntries.length} entries</span>
            <Button
              size="sm"
              variant="outline"
              className="h-7 text-xs"
              disabled={ipChecking}
              onClick={ipCheckNow}
            >
              {ipChecking ? "Checking…" : "Check now"}
            </Button>
          </div>
        </div>

        <div className="overflow-auto rounded-lg border bg-card font-mono text-xs" style={{ maxHeight: 320 }}>
          <table className="w-full border-collapse">
            <thead>
              <tr className="border-b text-left text-[10px] text-muted-foreground uppercase tracking-wider">
                <th className="px-3 py-2">IP</th>
                <th className="px-3 py-2">Country</th>
                <th className="px-3 py-2">City</th>
                <th className="px-3 py-2">Start</th>
                <th className="px-3 py-2">End</th>
                <th className="px-3 py-2">Source</th>
              </tr>
            </thead>
            <tbody>
              {ipEntries.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-3 py-6 text-center text-muted-foreground">
                    Waiting for first check…
                  </td>
                </tr>
              ) : (
                ipEntries.map((e, i) => (
                  <tr
                    key={`${e.ip}-${e.startTime}`}
                    className={cn(
                      "border-b last:border-0 transition-colors hover:bg-muted/30",
                      i === 0 && "bg-blue-500/5",
                    )}
                  >
                    <td className="px-3 py-2 font-semibold text-emerald-500">{e.ip}</td>
                    <td className="px-3 py-2">{e.country}</td>
                    <td className="px-3 py-2">{e.city}</td>
                    <td className="px-3 py-2 text-muted-foreground tabular-nums">{e.startTime}</td>
                    <td className="px-3 py-2 tabular-nums">
                      {e.startTime === e.endTime ? (
                        <span className="text-muted-foreground">—</span>
                      ) : (
                        <span className="text-blue-400">{e.endTime}</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-[10px] text-muted-foreground">{e.source}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
