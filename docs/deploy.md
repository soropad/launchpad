# Deploying SoroPad

Two scripts. `bootstrap-network.mjs` prepares a network once;
`deploy-token.mjs` launches tokens on it, as often as you like.

## Prerequisites

- Rust as pinned by `rust-toolchain.toml` (`rustup show` installs it) with the
  `wasm32v1-none` target. This is the only Wasm target the Stellar runtime
  accepts — a `wasm32-unknown-unknown` build under current Rust is rejected
  outright with `reference-types not enabled`.
- [`stellar-cli`](https://github.com/stellar/stellar-cli) v28 or later. The
  older `soroban` binary is deprecated and will not work here.
- A funded account, as a `stellar keys` identity or a secret key.

```bash
rustup show
stellar keys generate my-identity --network testnet --fund   # testnet only
```

## 1. Bootstrap the network

Builds the contracts, uploads all five wasms, deploys and initialises the
factory and its metadata registry, proposes the token wasm, and rewrites
`contracts/wasm-manifest.json` (plus the copy the frontend bundles at
`frontend/lib/wasm-manifest.json`; CI checks the two match).

```bash
node scripts/bootstrap-network.mjs --network testnet --source my-identity
```

The factory will not accept a token wasm, not even its first one, until
4,320 ledgers (about 6 hours) after it was proposed. So bootstrap runs in two
passes. The first prints the ledger at which the proposal becomes acceptable
and the command to run then. The second, run with `--factory C...`, accepts it:

```bash
node scripts/bootstrap-network.mjs --network testnet --source my-identity \
  --factory C... --skip-build
```

Until the second pass, `deploy_token` fails. Every step is idempotent:
re-uploading a wasm the network already has returns the same hash, and a
re-run skips whatever is already done. Pass `--factory` in the same way to
move an existing factory to a new token wasm instead of deploying a second one.

The script refuses to record a hash the network did not return, so the manifest
can never vouch for a binary that was not actually uploaded.

Put the factory address it prints into `frontend/.env.local`:

```
NEXT_PUBLIC_FACTORY_ADDRESS_TESTNET=C...
```

## 2. Launch a token

```bash
node scripts/deploy-token.mjs --network testnet --source my-identity \
  --name "My Token" --symbol MTK --supply 1000000 --max-supply 10000000
```

One atomic `deploy_token` call: the factory creates the contract and
initializes it in the same invocation, so a launch either fully happens or does
not happen at all. There is no half-initialized token to clean up.

`--supply` and `--max-supply` are in whole tokens and are scaled by
`--decimals` using integer arithmetic, so `--supply 2500000.5` becomes exactly
`25000005000000` base units at 7 decimals.

| Flag | Required | Default | Description |
|---|---|---|---|
| `--network` | Yes | — | Network to launch on |
| `--source` | Yes | — | `stellar keys` identity or secret key |
| `--name` | Yes | — | Token name |
| `--symbol` | Yes | — | Token symbol |
| `--supply` | Yes | — | Initial supply, in whole tokens |
| `--factory` | No | from `.env.local` | Factory address |
| `--admin` | No | `--source` address | Token admin |
| `--max-supply` | No | uncapped | Hard cap, in whole tokens |
| `--decimals` | No | `7` | Decimal precision, max 18 |
| `--compliance-node` | No | none | Compliance contract address |
| `--auth-required` | No | off | Holders must be authorized to receive |
| `--auth-revocable` | No | off | Admin may revoke holder authorization |

## Going to mainnet

The same two commands, with `--network mainnet` and a funded mainnet key.
Before you run them:

1. **Set a real RPC endpoint.** SDF runs no public mainnet Soroban RPC. The
   built-in default is a community endpoint; set
   `NEXT_PUBLIC_MAINNET_SOROBAN_RPC_URL` to your own provider.
2. **Get the contracts audited.** They are unaudited. Anything launched through
   them holds real value, and `upgrade` is admin-only but not timelocked.
3. **Decide who holds the factory admin key.** That key sets the token wasm
   hash every future launch is created from. Treat it as the most sensitive
   secret in the system.
4. **Dry-run on testnet first**, with the same flags you intend to use.

Then:

```bash
node scripts/bootstrap-network.mjs --network mainnet --source prod-identity
```

Record the printed factory address in `NEXT_PUBLIC_FACTORY_ADDRESS_MAINNET`,
commit the updated `contracts/wasm-manifest.json`, and tag the commit — the
manifest's hashes are only meaningful next to the source that produced them,
and only reproducible on the pinned toolchain.

### Rolling back

Contract deployments are immutable and the factory keeps an append-only index,
so there is nothing to un-deploy. To stop new launches using a bad token wasm,
call `propose_token_wasm_hash` with the previous hash and, after the same
delay, `accept_token_wasm_hash` (`cancel_token_wasm_proposal` withdraws a
pending proposal). Already-launched tokens are unaffected. To move existing tokens onto new logic, each token's admin calls
`upgrade` on their own contract.

## Current testnet deployment

Redeployed on 2026-12-17 from this repo on the pinned toolchain. The previous
factory (`CAMMOVC7…PB2D`) predates the current `TokenConfig` and cannot launch
tokens from the current frontend.

| | |
|---|---|
| Factory | `CCCYRX3DKCBS6MTSYD6AB6RVPPCLH5QHNOQBUDA7W5PEFBJ4ZXPDKJQ3` |
| Metadata registry | `CB5ZTKPXH4C4WICVRFDRRVRO7TZSBAJ7ZCEAXZ5WN5XXUCEVCN2NCJC6` |
| Token wasm | `ac3360a0b4be58a0729f6aecdf9c413c625ffb89f39df4aa185e0b9f8d2c4ac7` |
| Vesting wasm | `307ef4000b6309a9acf87fa376ea9005fd063ae4c656351bf283d936b421a767` |
| Factory wasm | `1aad60736057c5a907598c029ee34868e75a559069aa6585afd6e03d1615af32` |
| Airdrop wasm | `443942d5c3382e7db2b9982730eba35c68fa761ed175202815f7ef55589ba230` |
| Metadata registry wasm | `83cec4e0d078bfdfd339c8bedd7067c27e5830bd6a664c5dacaa737dd18bc979` |

## Verifying a deployment

`contracts/wasm-manifest.json` records each wasm hash per network, and CI
re-checks it against a fresh build on every push. To verify by hand:

```bash
stellar contract build
sha256sum target/wasm32v1-none/release/*.wasm
```

These must match the manifest. They only reproduce on the pinned toolchain: a
different rustc produces a different hash from identical source.
