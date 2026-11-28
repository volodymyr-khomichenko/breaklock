export type RestMessage = {
  id: string;
  category: string;
  headline: string;
  description: string;
  theme: "shore" | "sage" | "dune" | "dusk" | "lagoon" | "dawn";
};

export const MESSAGES: readonly {
  id: string;
  category: string;
  headline: string;
  description: string;
}[];

export function parseRest(stored: unknown): RestMessage | null;
export function pickRest(previous?: string, roll?: number): string;
