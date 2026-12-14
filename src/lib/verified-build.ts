const statuses = ["Development Build", "Release Candidate", "Released"] as const;

export interface VerifiedBuild {
  version: string;
  commit: string;
  sha256: string;
  verifiedAt: string;
  status: (typeof statuses)[number];
  archiveUrl: string;
}

export function parseVerifiedBuild(value: string | undefined): VerifiedBuild | null {
  if (!value) return null;
  try {
    const build = JSON.parse(value) as VerifiedBuild;
    const url = new URL(build.archiveUrl);
    if (
      !/^\d+\.\d+\.\d+$/.test(build.version) ||
      !/^[a-f0-9]{40}$/.test(build.commit) ||
      !/^[a-f0-9]{64}$/.test(build.sha256) ||
      new Date(build.verifiedAt).toISOString() !== build.verifiedAt ||
      !statuses.includes(build.status) ||
      url.protocol !== "https:" ||
      !/^breaklock-[a-z0-9]+-volodymyrkhomichenko\.vercel\.app$/.test(url.host) ||
      url.href !== `${url.origin}/__breaklock_technical/breaklock-${build.version}-cws.zip`
    ) return null;
    return build;
  } catch {
    return null;
  }
}

export function formatVerifiedTime(timestamp: string, timeZone?: string) {
  const date = new Date(timestamp);
  const day = new Intl.DateTimeFormat("en-US", {
    month: "long", day: "numeric", year: "numeric", timeZone,
  }).format(date);
  const time = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23", timeZone,
  }).format(date);
  return `${day} — ${time}`;
}
