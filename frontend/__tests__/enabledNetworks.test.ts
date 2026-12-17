/**
 * Mainnet is offered only when a mainnet factory is configured. Without one
 * every launch fails at signing time, so the switcher must not offer it.
 */
const ENV_KEYS = [
  "NEXT_PUBLIC_FACTORY_ADDRESS",
  "NEXT_PUBLIC_FACTORY_ADDRESS_TESTNET",
  "NEXT_PUBLIC_FACTORY_ADDRESS_MAINNET",
] as const;
const saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));

function load(env: Partial<Record<(typeof ENV_KEYS)[number], string>>) {
  for (const k of ENV_KEYS) delete process.env[k];
  Object.assign(process.env, env);
  let mod!: typeof import("@/types/network");
  jest.isolateModules(() => {
    mod = jest.requireActual<typeof import("@/types/network")>("@/types/network");
  });
  return mod;
}

afterAll(() => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

it("offers only testnet when no mainnet factory is set", () => {
  const n = load({ NEXT_PUBLIC_FACTORY_ADDRESS_TESTNET: "CTEST" });
  expect(n.ENABLED_NETWORKS).toEqual(["testnet"]);
  expect(n.isNetworkEnabled("mainnet")).toBe(false);
});

it("offers testnet from the manifest when no variable is set", () => {
  const n = load({});
  expect(n.ENABLED_NETWORKS).toEqual(["testnet"]);
  expect(n.NETWORKS.testnet.factoryAddress).toMatch(/^C[A-Z2-7]{55}$/);
});

it("never enables mainnet from the generic fallback variable", () => {
  const n = load({ NEXT_PUBLIC_FACTORY_ADDRESS: "CGENERIC" });
  expect(n.ENABLED_NETWORKS).toEqual(["testnet"]);
  expect(n.NETWORKS.testnet.factoryAddress).toBe("CGENERIC");
  expect(n.NETWORKS.mainnet.factoryAddress).toBeUndefined();
});

it("treats an empty mainnet variable as unset", () => {
  const n = load({
    NEXT_PUBLIC_FACTORY_ADDRESS_TESTNET: "CTEST",
    NEXT_PUBLIC_FACTORY_ADDRESS_MAINNET: "",
  });
  expect(n.ENABLED_NETWORKS).toEqual(["testnet"]);
});

it("offers mainnet once its factory is configured", () => {
  const n = load({
    NEXT_PUBLIC_FACTORY_ADDRESS_TESTNET: "CTEST",
    NEXT_PUBLIC_FACTORY_ADDRESS_MAINNET: "CMAIN",
  });
  expect(n.ENABLED_NETWORKS).toEqual(["testnet", "mainnet"]);
  expect(n.NETWORKS.mainnet.factoryAddress).toBe("CMAIN");
});
