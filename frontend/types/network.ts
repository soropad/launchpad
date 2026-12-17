import * as StellarSdk from "@stellar/stellar-sdk";
import manifest from "@/lib/wasm-manifest.json";

type Deployments = Partial<Record<"testnet" | "mainnet", { address?: string }>>;
const deployed = (manifest.factory as { deployments?: Deployments }).deployments ?? {};

/** First non-empty value: an empty env variable counts as unset. */
const pick = (...vals: (string | undefined)[]) => vals.find((v) => v) || undefined;

export type NetworkType = "testnet" | "mainnet";

export interface NetworkConfig {
  network: NetworkType;
  horizonUrl: string;
  rpcUrl: string;
  passphrase: string;
  /**
   * Address of the token factory deployed on this network.
   *
   * Every token launch goes through the factory's atomic `deploy_token`, so a
   * network without one cannot launch tokens. The per-network variable wins;
   * otherwise the address recorded in lib/wasm-manifest.json is used.
   * `NEXT_PUBLIC_FACTORY_ADDRESS` is a testnet-only fallback: it never enables
   * mainnet, so a testnet factory cannot end up behind the mainnet switch.
   */
  factoryAddress?: string;
}

export const NETWORKS: Record<NetworkType, NetworkConfig> = {
  testnet: {
    network: "testnet",
    horizonUrl:
      process.env.NEXT_PUBLIC_TESTNET_HORIZON_URL ??
      "https://horizon-testnet.stellar.org",
    // Both spellings are accepted, and SettingsProvider reads the same chain.
    // This file used to honour only NEXT_PUBLIC_TESTNET_RPC_URL while
    // .env.example documented NEXT_PUBLIC_TESTNET_SOROBAN_RPC_URL, so setting
    // the documented variable changed nothing here.
    rpcUrl:
      process.env.NEXT_PUBLIC_TESTNET_SOROBAN_RPC_URL ??
      process.env.NEXT_PUBLIC_TESTNET_RPC_URL ??
      process.env.NEXT_PUBLIC_SOROBAN_RPC_URL ??
      "https://soroban-testnet.stellar.org",
    passphrase: StellarSdk.Networks.TESTNET,
    factoryAddress: pick(
      process.env.NEXT_PUBLIC_FACTORY_ADDRESS_TESTNET,
      process.env.NEXT_PUBLIC_FACTORY_ADDRESS,
      deployed.testnet?.address,
    ),
  },
  mainnet: {
    network: "mainnet",
    horizonUrl:
      process.env.NEXT_PUBLIC_MAINNET_HORIZON_URL ?? "https://horizon.stellar.org",
    // SDF runs no public mainnet Soroban RPC; this default is a community
    // endpoint and should be replaced with your own for anything serious.
    rpcUrl:
      process.env.NEXT_PUBLIC_MAINNET_SOROBAN_RPC_URL ??
      process.env.NEXT_PUBLIC_MAINNET_RPC_URL ??
      "https://mainnet.sorobanrpc.com",
    passphrase: StellarSdk.Networks.PUBLIC,
    factoryAddress: pick(
      process.env.NEXT_PUBLIC_FACTORY_ADDRESS_MAINNET,
      deployed.mainnet?.address,
    ),
  },
};

/**
 * Networks the app offers. A network without a token factory cannot launch
 * tokens, so it is hidden rather than offered and left to fail at signing
 * time. Mainnet appears as soon as NEXT_PUBLIC_FACTORY_ADDRESS_MAINNET is set.
 */
export const ENABLED_NETWORKS: NetworkType[] = (
  ["testnet", "mainnet"] as const
).filter((n) => Boolean(NETWORKS[n].factoryAddress));

export function isNetworkEnabled(n: NetworkType): boolean {
  return ENABLED_NETWORKS.includes(n);
}
