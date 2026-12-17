"use client";

import {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useNetwork } from "./NetworkProvider";
import type { WalletAdapter } from "../lib/wallets";
import { getWalletAdapter } from "../lib/wallets";
import { WalletModal } from "../components/WalletModal";

/* ── Public context shape ─────────────────────────────────────────── */
export interface WalletContextValue {
  /** Whether the wallet is currently connected and authorised */
  connected: boolean;
  /** The Stellar public key (G…) when connected, otherwise `null` */
  publicKey: string | null;
  /** Whether a connect / disconnect operation is in-flight */
  loading: boolean;
  /** The currently connected wallet adapter ID */
  walletId: string | null;
  /** The currently connected wallet name */
  walletName: string | null;
  /** Request wallet access and retrieve the public key (opens wallet selection modal) */
  connect: () => Promise<void>;
  /** Revoke local connection state */
  disconnect: () => void;
  /**
   * Sign a Soroban / Stellar transaction XDR with the connected wallet.
   * Returns the signed XDR string.
   */
  signTransaction: (
    xdr: string,
    opts?: { networkPassphrase?: string; address?: string },
  ) => Promise<string>;
}

export const WalletContext = createContext<WalletContextValue | undefined>(
  undefined,
);

/* ── Local storage keys ───────────────────────────────────────────── */
const STORAGE_KEY_ADDRESS = "soropad:wallet:address";
const STORAGE_KEY_TIMESTAMP = "soropad:wallet:timestamp";
/** Adapter ID of the wallet the user picked, so reconnect and signing use it. */
const STORAGE_KEY_WALLET_ID = "soropad:wallet:id";
/**
 * Sessions stored before the ID was recorded could only have been Freighter,
 * now Varial. getWalletAdapter also maps the old "freighter" ID to it.
 */
const DEFAULT_WALLET_ID = "varial";

function clearStoredSession() {
  try {
    localStorage.removeItem(STORAGE_KEY_ADDRESS);
    localStorage.removeItem(STORAGE_KEY_TIMESTAMP);
    localStorage.removeItem(STORAGE_KEY_WALLET_ID);
  } catch {
    // Storage unavailable (private mode): nothing to clear.
  }
}

function storeSession(walletId: string, address: string) {
  try {
    localStorage.setItem(STORAGE_KEY_ADDRESS, address);
    localStorage.setItem(STORAGE_KEY_TIMESTAMP, Date.now().toString());
    localStorage.setItem(STORAGE_KEY_WALLET_ID, walletId);
  } catch {
    // Storage unavailable: the session just won't survive a reload.
  }
}

/* ── Provider ─────────────────────────────────────────────────────── */
export function WalletProvider({ children }: { children: ReactNode }) {
  const { networkConfig } = useNetwork();
  const [publicKey, setPublicKey] = useState<string | null>(null);
  // The adapter that connected `publicKey`. signTransaction routes through
  // it, so it must be set whenever publicKey is (#247).
  const [walletId, setWalletId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [showModal, setShowModal] = useState(false);

  const connected = publicKey !== null && walletId !== null;
  const walletName = walletId ? getWalletAdapter(walletId)?.name || null : null;

  /* ── Auto-reconnect on mount ──────────────────────────────────── */
  useEffect(() => {
    let cancelled = false;

    async function reconnect() {
      if (typeof window === "undefined") return;

      let storedAddress: string | null = null;
      let storedId: string | null = null;
      try {
        storedAddress = localStorage.getItem(STORAGE_KEY_ADDRESS);
        storedId = localStorage.getItem(STORAGE_KEY_WALLET_ID);
      } catch {
        // Storage unavailable: still try the default wallet below.
      }

      // With no stored session, still ask Varial: a site it has already
      // authorised reconnects silently, as it did before adapters existed.
      const adapter = getWalletAdapter(storedId ?? DEFAULT_WALLET_ID);
      if (!adapter) {
        clearStoredSession();
        return;
      }

      try {
        // getPublicKey never prompts: it returns null unless the wallet
        // has already granted this site access.
        const address = (await adapter.isAvailable())
          ? await adapter.getPublicKey()
          : null;
        if (cancelled) return;
        if (!address) {
          if (storedAddress) clearStoredSession();
          return;
        }
        setPublicKey(address);
        setWalletId(adapter.id);
        storeSession(adapter.id, address);
      } catch {
        if (!cancelled) clearStoredSession();
      }
    }

    reconnect();
    return () => {
      cancelled = true;
    };
  }, []);

  /* ── handleWalletSelect() ─────────────────────────────────────── */
  // Connects through the adapter the user picked in the modal (#248).
  const handleWalletSelect = useCallback(async (adapter: WalletAdapter) => {
    setLoading(true);
    try {
      const address = await adapter.connect();
      setPublicKey(address);
      setWalletId(adapter.id);
      storeSession(adapter.id, address);
    } catch (err) {
      console.error(`[WalletProvider] ${adapter.name} connect failed:`, err);
    } finally {
      setLoading(false);
    }
  }, []);

  /* ── connect() ────────────────────────────────────────────────── */
  const connect = useCallback(async () => {
    setShowModal(true);
  }, []);

  /* ── disconnect() ─────────────────────────────────────────────── */
  const disconnect = useCallback(() => {
    const adapter = walletId ? getWalletAdapter(walletId) : undefined;
    adapter?.disconnect().catch(() => {});
    setPublicKey(null);
    setWalletId(null);
    clearStoredSession();
  }, [walletId]);

  /* ── signTransaction() ────────────────────────────────────────── */
  const signTransaction = useCallback(
    async (
      xdr: string,
      opts?: { networkPassphrase?: string; address?: string },
    ): Promise<string> => {
      if (!walletId) {
        throw new Error("No wallet connected");
      }

      const adapter = getWalletAdapter(walletId);
      if (!adapter) {
        throw new Error("Wallet adapter not found");
      }

      const finalOpts = {
        networkPassphrase: networkConfig.passphrase,
        ...opts,
      };

      return await adapter.signTransaction(xdr, finalOpts);
    },
    [walletId, networkConfig.passphrase],
  );

  /* ── Memoised value ───────────────────────────────────────────── */
  const value = useMemo<WalletContextValue>(
    () => ({
      connected,
      publicKey,
      loading,
      walletId,
      walletName,
      connect,
      disconnect,
      signTransaction,
    }),
    [
      connected,
      publicKey,
      loading,
      walletId,
      walletName,
      connect,
      disconnect,
      signTransaction,
    ],
  );

  return (
    <WalletContext.Provider value={value}>
      {children}
      <WalletModal
        isOpen={showModal}
        onClose={() => setShowModal(false)}
        onSelectWallet={handleWalletSelect}
      />
    </WalletContext.Provider>
  );
}
