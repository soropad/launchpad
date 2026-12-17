/**
 * WalletProvider must remember which wallet the user picked and sign through
 * that wallet's adapter (#247, #248). Before the fix, walletId had no setter,
 * so every signTransaction threw "No wallet connected", and the modal's chosen
 * adapter was ignored in favour of hard-wired Freighter (now Varial) calls.
 */
import { act, render, screen, waitFor } from "@testing-library/react";
import { useContext, useEffect } from "react";
import type { WalletAdapter } from "@/app/lib/wallets";

const PASSPHRASE = "Test SDF Network ; September 2015";

function makeAdapter(id: string, address: string | null): jest.Mocked<WalletAdapter> {
  return {
    id,
    name: id.toUpperCase(),
    icon: id.slice(0, 2).toUpperCase(),
    isAvailable: jest.fn().mockResolvedValue(true),
    connect: jest.fn().mockResolvedValue(address ?? "GCONNECTED"),
    disconnect: jest.fn().mockResolvedValue(undefined),
    signTransaction: jest.fn().mockResolvedValue(`signed-by-${id}`),
    getPublicKey: jest.fn().mockResolvedValue(address),
  };
}

const mockVarial = makeAdapter("varial", null);
const mockAlbedo = makeAdapter("albedo", null);
const varial = mockVarial;
const albedo = mockAlbedo;

jest.mock("@/app/lib/wallets", () => ({
  get walletAdapters() {
    return [mockVarial, mockAlbedo];
  },
  getWalletAdapter: (id: string) =>
    [mockVarial, mockAlbedo].find((a) => a.id === id),
}));

jest.mock("@/app/providers/NetworkProvider", () => ({
  useNetwork: () => ({ networkConfig: { passphrase: PASSPHRASE } }),
}));

// Lift the modal's onSelectWallet out so the test can pick a wallet directly.
let mockSelectWallet: ((a: WalletAdapter) => Promise<void> | void) | null = null;
jest.mock("@/app/components/WalletModal", () => ({
  WalletModal: (props: { onSelectWallet: (a: WalletAdapter) => void }) => {
    mockSelectWallet = props.onSelectWallet;
    return null;
  },
}));

import { WalletContext, WalletProvider } from "@/app/providers/WalletProvider";

type Ctx = NonNullable<React.ContextType<typeof WalletContext>>;
const latest: { ctx: Ctx | null } = { ctx: null };
function Probe() {
  const value = useContext(WalletContext)!;
  useEffect(() => {
    latest.ctx = value;
  }, [value]);
  return <span data-testid="wallet">{value.walletId ?? "none"}</span>;
}

beforeEach(() => {
  jest.clearAllMocks();
  localStorage.clear();
  varial.getPublicKey.mockResolvedValue(null);
  albedo.getPublicKey.mockResolvedValue(null);
});

it("signs through the adapter the user picked, not a hard-wired Varial", async () => {
  render(<WalletProvider><Probe /></WalletProvider>);

  await act(async () => {
    await mockSelectWallet!(albedo);
  });

  expect(albedo.connect).toHaveBeenCalledTimes(1);
  expect(varial.connect).not.toHaveBeenCalled();
  expect(screen.getByTestId("wallet").textContent).toBe("albedo");
  expect(latest.ctx!.connected).toBe(true);

  await expect(latest.ctx!.signTransaction("XDR")).resolves.toBe("signed-by-albedo");
  expect(albedo.signTransaction).toHaveBeenCalledWith("XDR", { networkPassphrase: PASSPHRASE });
  expect(varial.signTransaction).not.toHaveBeenCalled();
});

it("reconnects with the stored wallet and can still sign after a reload", async () => {
  localStorage.setItem("soropad:wallet:address", "GSTORED");
  localStorage.setItem("soropad:wallet:id", "albedo");
  albedo.getPublicKey.mockResolvedValue("GSTORED");

  render(<WalletProvider><Probe /></WalletProvider>);

  await waitFor(() => expect(screen.getByTestId("wallet").textContent).toBe("albedo"));
  expect(latest.ctx!.publicKey).toBe("GSTORED");
  await expect(latest.ctx!.signTransaction("XDR")).resolves.toBe("signed-by-albedo");
});

it("treats a pre-#247 session (address but no wallet id) as Varial, formerly Freighter", async () => {
  localStorage.setItem("soropad:wallet:address", "GOLD");
  varial.getPublicKey.mockResolvedValue("GOLD");

  render(<WalletProvider><Probe /></WalletProvider>);

  await waitFor(() => expect(screen.getByTestId("wallet").textContent).toBe("varial"));
  await expect(latest.ctx!.signTransaction("XDR")).resolves.toBe("signed-by-varial");
});

it("disconnect clears the wallet so signing is refused", async () => {
  render(<WalletProvider><Probe /></WalletProvider>);
  await act(async () => {
    await mockSelectWallet!(varial);
  });
  act(() => latest.ctx!.disconnect());

  expect(latest.ctx!.connected).toBe(false);
  expect(localStorage.getItem("soropad:wallet:id")).toBeNull();
  await expect(latest.ctx!.signTransaction("XDR")).rejects.toThrow("No wallet connected");
});
