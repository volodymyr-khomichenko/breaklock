import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { DemoStatistics } from "@/components/demo-statistics";
import { createDemoTimer, readDemoStorage, statisticsKey, type DemoStatistics as StatisticsData } from "@/lib/demo-timer";

export const Route = createFileRoute("/statistics")({
  head: () => ({ meta: [{ title: "Breaklock Statistics" }, { name: "robots", content: "noindex, nofollow" }] }),
  component: Statistics,
});

function Statistics() {
  const [data, setData] = useState<StatisticsData | null>(null);
  const [now, setNow] = useState(0);
  useEffect(() => {
    function refresh() {
      setNow(Date.now());
      setData(readDemoStorage(statisticsKey, null));
    }
    refresh();
    window.addEventListener("storage", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      window.removeEventListener("storage", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, []);

  return <DemoStatistics data={data} now={now} clear={() => {
    const timer = createDemoTimer(({ statistics }) => {
      setData(statistics);
      timer.close();
    }, () => {});
    timer.clear();
  }} />;
}
