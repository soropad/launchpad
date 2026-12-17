# SoroPad — Soroban Token Launchpad

An open-source, full-stack platform for deploying and managing SEP-41 tokens on
Stellar's Soroban smart contract platform, with no code required.

Built for founders, DAOs and developers who need a clean interface to launch
tokens with vesting schedules, airdrops, mint/burn controls and allowances.
Before you use a control, the interface tells you which ones are permanent.

---

## Features

- One-step SEP-41 token launch through an on-chain factory
- Configurable supply, decimals, max cap, transfer fee and metadata
- Cliff + linear vesting schedules per wallet, with solvency checks
- Merkle airdrops: publish a root, recipients claim against it
- Admin panel: mint, burn, allowances, ownership transfer
- Dashboard: supply metrics, holder table, vesting progress
- [Varial](https://www.varialwallet.com/) wallet (formerly Freighter)
- Testnet today; mainnet once a mainnet factory is deployed

---

## Status

Live on **Stellar testnet**. Current addresses, wasm hashes and the
deployment runbook are in [`docs/deploy.md`](docs/deploy.md).

| | |
|---|---|
| Factory | `CCCYRX3DKCBS6MTSYD6AB6RVPPCLH5QHNOQBUDA7W5PEFBJ4ZXPDKJQ3` |
| Metadata registry | `CB5ZTKPXH4C4WICVRFDRRVRO7TZSBAJ7ZCEAXZ5WN5XXUCEVCN2NCJC6` |

Mainnet is not deployed yet, and the app hides it until it is.

---

## Tech stack

| Layer | Tech |
|---|---|
| Smart contracts | Rust + soroban-sdk 27 (`wasm32v1-none`) |
| Frontend | Next.js 16 + React 19 + TypeScript |
| Styling | Tailwind CSS |
| Wallet | `@stellar/varial-sdk` |
| Chain access | Stellar RPC + Horizon |
| Testing | `cargo test`, Jest, Playwright |

---

## Project structure

```
launchpad/
├── contracts/
│   ├── token/              # SEP-41 token
│   ├── vesting/            # Cliff + linear vesting
│   ├── factory/            # Atomic deploy_token + deployment index
│   ├── airdrop/            # Merkle airdrop
│   ├── metadata-registry/  # On-chain token metadata
│   └── wasm-manifest.json  # Wasm hashes per version, checked in CI
├── frontend/
│   ├── app/                # Next.js App Router pages and API routes
│   ├── components/         # UI components
│   ├── hooks/              # Stellar/Soroban React hooks
│   ├── lib/                # Contract clients and utilities
│   ├── messages/           # Translations (en, es, fr, zh)
│   └── e2e/                # Playwright tests
├── scripts/                # Network bootstrap and token deploy scripts
└── docs/                   # Runbooks, event schema, feature guides
```

---

## Getting started

### Prerequisites

- Node.js 20+
- Rust as pinned by `rust-toolchain.toml` (`rustup show` installs it)
- `stellar-cli` v28+ (the older `soroban` binary will not work)
- The Varial browser extension

### Run locally

```bash
git clone https://github.com/soropad/launchpad.git
cd launchpad

# Build and test the contracts
stellar contract build
cargo test

# Start the frontend against testnet
cd frontend
cp ../.env.example .env.local   # already points at the testnet factory
npm install
npm run dev
```

### Deploy your own

```bash
# Once per network: uploads the wasms and deploys the factory and registry.
# The factory enforces a ~6 hour delay before it accepts its token wasm, so
# this runs in two passes; the first pass prints the second command.
node scripts/bootstrap-network.mjs --network testnet --source my-identity

# Then launch tokens against it, as often as you like.
node scripts/deploy-token.mjs --network testnet --source my-identity \
  --name "My Token" --symbol MTK --supply 1000000
```

See [`docs/deploy.md`](docs/deploy.md) for the full runbook.

---

## Contributing

Contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for setup and
PR guidelines, and [SECURITY.md](SECURITY.md) to report a vulnerability.

## License

MIT
