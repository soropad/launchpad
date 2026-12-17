/**
 * Wallet registry - exports all available wallet adapters
 */

import type { WalletAdapter } from "./types";
import { varialAdapter } from "./varial";
import { albedoAdapter } from "./albedo";
import { lobstrAdapter } from "./lobstr";

export * from "./types";

/**
 * All available wallet adapters
 */
export const walletAdapters: WalletAdapter[] = [
  varialAdapter,
  albedoAdapter,
  lobstrAdapter,
];

/**
 * Get a wallet adapter by ID
 */
export function getWalletAdapter(id: string): WalletAdapter | undefined {
  // Freighter was renamed Varial (2026-10-29); sessions saved under the old
  // ID belong to the same extension.
  const resolved = id === "freighter" ? "varial" : id;
  return walletAdapters.find((adapter) => adapter.id === resolved);
}

/**
 * Get all available (installed) wallet adapters
 */
export async function getAvailableWallets(): Promise<WalletAdapter[]> {
  const available = await Promise.all(
    walletAdapters.map(async (adapter) => ({
      adapter,
      isAvailable: await adapter.isAvailable(),
    }))
  );

  return available
    .filter(({ isAvailable }) => isAvailable)
    .map(({ adapter }) => adapter);
}
