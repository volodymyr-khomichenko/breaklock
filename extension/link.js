export const EXTENSION_ID = "docfkkbfckdpmldkcmfkmkkpnbdjepof";

export const APP_URL = "https://breaklock-two.vercel.app/?app=1";

export const APP_ORIGINS = [
  "https://breaklock-two.vercel.app/*",
  "https://breaklock-volodymyrkhomichenko.vercel.app/*",
];

export function isAppUrl(value) {
  if (!value) return false;
  try {
    const url = new URL(value);
    const modes = url.searchParams.getAll("app");
    return APP_ORIGINS.includes(`${url.origin}/*`) && url.pathname === "/" &&
      modes.length === 1 && (modes[0] === "1" || modes[0] === '"1"');
  } catch {
    return false;
  }
}
