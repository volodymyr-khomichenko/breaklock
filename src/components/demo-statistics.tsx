import { useState } from "react";
import type { DemoStatistics as StatisticsData } from "@/lib/demo-timer";
import { dailyInsight, dailyRows } from "../../extension/statistics.js";
import uiCss from "../../extension/ui.css?inline";
import statisticsCss from "../../extension/statistics.css?inline";

function duration(ms: number) {
  const minutes = Math.floor(ms / 60_000);
  if (!minutes && ms > 0) return "<1 min";
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} hr ${minutes % 60} min`;
}

const dateFormat = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
const actionsCss = ".demo-statistics .choice{display:flex;flex-wrap:wrap;gap:8px}.demo-statistics .choice button,.demo-statistics .choice a{padding:5px 8px}.demo-statistics .choice a{align-self:center;color:var(--accent);font-size:13px}";

export function DemoStatistics({ data, now, clear }: {
  data: StatisticsData | null;
  now: number;
  clear: () => void;
}) {
  const [period, setPeriod] = useState(7);
  const [cleared, setCleared] = useState(false);
  const [yesterday, today] = dailyRows(data, now, 2);
  const insight = dailyInsight(yesterday);
  const rows = dailyRows(data, now, period).reverse();
  const max = Math.max(0, ...rows.flatMap(({ focusMs, breakMs }) => [focusMs, breakMs]));
  const empty = max === 0 && rows.every((row) => !row.focusCount && !row.breakCount);
  return (
    <>
      <style>{uiCss + statisticsCss + actionsCss}</style>
      <main className="demo-statistics">
        <header className="brand"><img src="/brand/logo-mark.svg" alt="" />Breaklock</header>
        <div><h1>Statistics</h1><p className="note">Recorded demo timer activity in this browser.</p></div>
        <div className="daily">
          {([["Today", today], ["Yesterday", yesterday]] as const).map(([title, row]) => (
            <section key={title} className="panel">
              <h2>{title}</h2>
              <dl>
                <div><dt>Focus time</dt><dd>{duration(row.focusMs)}</dd></div>
                <div><dt>Break time</dt><dd>{duration(row.breakMs)}</dd></div>
                <div><dt>Completed sessions</dt><dd>{row.focusCount}</dd></div>
                <div><dt>Completed breaks</dt><dd>{row.breakCount}</dd></div>
              </dl>
            </section>
          ))}
        </div>
        {insight && <p className="note">{insight}</p>}
        <section className="panel">
          <div className="history-header"><h2>History</h2><label>Period{" "}
            <select value={period} onChange={(event) => setPeriod(Number(event.target.value))}>
              <option value={7}>Last 7 days</option>
              <option value={30}>Last 30 days</option>
            </select>
          </label></div>
          {empty ? <p className="note">No timer activity recorded for this period.</p> : (
            <ul className="history">{rows.map(({ time, focusMs, breakMs }) => (
              <li key={time}>
                <strong>{dateFormat.format(time)}</strong>
                <div className="comparison">{([["Focus", focusMs], ["Break", breakMs]] as const).map(([label, value]) => (
                  <div className={label.toLowerCase()} key={label}>
                    <span>{label} {duration(value)}</span>
                    <meter max={Math.max(1, max)} value={value} aria-label={`${label}: ${duration(value)}`} />
                  </div>
                ))}</div>
              </li>
            ))}</ul>
          )}
        </section>
        <div className="choice">
          <button id="clear" type="button" onClick={() => {
            if (window.confirm("Clear all recorded focus and break statistics from this browser?")) {
              clear();
              setCleared(true);
            }
          }}>Clear statistics</button>
          <a href="/?demo=1">Back to timer</a>
        </div>
        {cleared && <p className="note" role="status">Statistics cleared.</p>}
      </main>
    </>
  );
}
