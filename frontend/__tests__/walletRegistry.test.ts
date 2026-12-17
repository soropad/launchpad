/**
 * Freighter was renamed Varial on 2026-10-29. Sessions saved before the
 * rename carry the wallet ID "freighter" and must still resolve to the
 * Varial adapter, or returning users would be silently logged out.
 */
import { getWalletAdapter, walletAdapters } from "@/app/lib/wallets";

it("offers Varial and resolves the pre-rename Freighter ID to it", () => {
  expect(walletAdapters.map((a) => a.id)).toContain("varial");
  expect(getWalletAdapter("varial")?.name).toBe("Varial");
  expect(getWalletAdapter("freighter")).toBe(getWalletAdapter("varial"));
});

it("returns undefined for unknown wallet IDs", () => {
  expect(getWalletAdapter("metamask")).toBeUndefined();
});
