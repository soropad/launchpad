/**
 * Varial wallet adapter (formerly Freighter).
 *
 * SDF renamed Freighter to Varial on 2026-10-29. @stellar/varial-sdk is the
 * renamed @stellar/freighter-api and speaks the same extension protocol, so a
 * user who still has the extension under its old name connects the same way.
 */

import {
  isConnected as varialIsConnected,
  isAllowed as varialIsAllowed,
  setAllowed as varialSetAllowed,
  getAddress as varialGetAddress,
  signTransaction as varialSignTransaction,
  disconnect as varialDisconnect,
} from "@stellar/varial-sdk";
import type { WalletAdapter } from "./types";

export const VARIAL_INSTALL_URL = "https://www.varialwallet.com/";

export const varialAdapter: WalletAdapter = {
  id: "varial",
  name: "Varial",
  icon: "VA",

  async isAvailable(): Promise<boolean> {
    try {
      const { isConnected } = await varialIsConnected();
      return isConnected;
    } catch {
      return false;
    }
  },

  async connect(): Promise<string> {
    const { isConnected } = await varialIsConnected();
    if (!isConnected) {
      window.open(VARIAL_INSTALL_URL, "_blank", "noopener");
      throw new Error("Varial is not installed");
    }

    await varialSetAllowed();
    const { address, error } = await varialGetAddress();

    if (error) {
      throw new Error(typeof error === "string" ? error : error.message);
    }

    if (!address) {
      throw new Error("Failed to get address from Varial");
    }

    return address;
  },

  async disconnect(): Promise<void> {
    // Revokes this site's access in the wallet, so the next visit asks again
    // rather than reconnecting silently.
    await varialDisconnect();
  },

  async signTransaction(
    xdr: string,
    opts?: { networkPassphrase?: string; address?: string }
  ): Promise<string> {
    const { signedTxXdr, error } = await varialSignTransaction(xdr, opts);

    if (error) {
      throw new Error(typeof error === "string" ? error : error.message);
    }

    return signedTxXdr;
  },

  async getPublicKey(): Promise<string | null> {
    try {
      const { isAllowed } = await varialIsAllowed();
      if (!isAllowed) return null;

      const { address } = await varialGetAddress();
      return address || null;
    } catch {
      return null;
    }
  },
};
