export type BreakActivity = { title: string; description: string; svg: string };
export type BreakSet = { id: number; slogan: string; subtitle: string; activities: BreakActivity[] };
export type BreakRotation = { bag: number[]; lastId: number | null; breakId: number | null; setId: number | null };

export function formatBreak(ms: number): string;
export function progressPercent(breakMinutes: number, endsAt: number, now: number): number;
export function unlockLabel(endsAt: number, now: number): string;
export function snapshotSet(id: number | null): BreakSet | null;
export function breakSetFor(
  state: { phase?: string },
  rotation: { setId?: number | null } | null | undefined,
  storedSet: BreakSet | null | undefined,
): BreakSet | null;
export function breakSetNeedsPersist(
  state: { phase?: string },
  rotation: { setId?: number | null } | null | undefined,
  storedSet: { id?: number; activities?: unknown[] } | null | undefined,
): boolean;
export function applyRotation(
  prev: Partial<BreakRotation> | null | undefined,
  next: { phase?: string; endsAt?: number | null },
  random?: () => number,
): BreakRotation;
