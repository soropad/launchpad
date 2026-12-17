#!/usr/bin/env node
/**
 * Bring a network up from nothing: build the contracts, upload every wasm,
 * deploy the factory and its metadata registry, point the factory at the
 * token wasm, and record the result in contracts/wasm-manifest.json.
 *
 * The factory changes its token wasm hash in two steps — propose, then accept
 * once TOKEN_WASM_CHANGE_DELAY_LEDGERS (~6 hours) have passed — and that
 * applies to the very first hash too. So bootstrapping a fresh network is two
 * runs of this script:
 *
 *   node scripts/bootstrap-network.mjs --network testnet --source alice
 *     → deploys everything and proposes the token wasm; prints the factory
 *   # ~6 hours later:
 *   node scripts/bootstrap-network.mjs --network testnet --source alice --factory C...
 *     → accepts the proposal; the factory can now launch tokens
 *
 * Every step is idempotent: re-uploading a wasm returns the same hash, an
 * existing registry is kept, a matching hash is left alone, and a pending
 * proposal is accepted only once it is due. Re-running is always safe.
 *
 * Writes contracts/wasm-manifest.json and its frontend copy,
 * frontend/lib/wasm-manifest.json.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
// Manifest key → crate. The wasm file is soroban_<key>.wasm.
const CONTRACTS = ["token", "vesting", "factory", "airdrop", "metadata_registry"];
const WASM_DIR = "target/wasm32v1-none/release";

const USAGE = `
Usage:
  node scripts/bootstrap-network.mjs --network <testnet|mainnet|futurenet|local> --source <identity>

Flags:
  --network     Network to bootstrap                                  [required]
  --source      stellar-cli identity or secret key to pay and own it  [required]
  --factory     Reuse an existing factory instead of deploying one    [optional]
  --skip-build  Use the wasm already in target/ as-is                 [optional]
`.trim();

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith("--")) continue;
    const key = argv[i].slice(2);
    const next = argv[i + 1];
    if (next && !next.startsWith("--")) { args[key] = next; i++; } else { args[key] = true; }
  }
  return args;
}

function stellar(args, { quiet = false } = {}) {
  if (!quiet) console.log(`  $ stellar ${args.join(" ")}`);
  return execFileSync("stellar", args, {
    cwd: ROOT,
    encoding: "utf-8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

/** Like `stellar`, but returns `{ ok, out, err }` instead of throwing. */
function tryStellar(args) {
  try {
    return { ok: true, out: stellar(args, { quiet: true }), err: "" };
  } catch (e) {
    return { ok: false, out: "", err: String(e.stderr ?? e.message) };
  }
}

function sha256(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

/** stellar-cli prints contract return values as JSON. */
function parseJson(out) {
  try { return JSON.parse(out); } catch { return out; }
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) { console.log(USAGE); process.exit(0); }

  for (const flag of ["network", "source"]) {
    if (typeof args[flag] !== "string") {
      console.error(`Error: --${flag} is required.\n\n${USAGE}`);
      process.exit(1);
    }
  }
  const { network, source } = args;
  const net = ["--source", source, "--network", network];
  const invoke = (id, fn, ...fnArgs) =>
    stellar(["contract", "invoke", "--id", id, ...net, "--", fn, ...fnArgs]);
  const read = (id, fn, ...fnArgs) =>
    tryStellar(["contract", "invoke", "--id", id, ...net, "--send=no", "--", fn, ...fnArgs]);

  const admin = stellar(["keys", "address", source], { quiet: true });

  if (!args["skip-build"]) {
    console.log("\n=== Building contracts ===");
    execFileSync("stellar", ["contract", "build"], { cwd: ROOT, stdio: "inherit" });
  }

  // ── 1. Upload every wasm ────────────────────────────────────────────
  console.log(`\n=== Uploading wasm to ${network} ===`);
  const hashes = {};
  const sizes = {};
  for (const name of CONTRACTS) {
    const wasm = `${WASM_DIR}/soroban_${name}.wasm`;
    const path = resolve(ROOT, wasm);
    sizes[name] = statSync(path).size;
    const hash = stellar(["contract", "upload", "--wasm", wasm, ...net], { quiet: true });

    // The network returns the hash it stored; it must equal the hash of the
    // file we just built, or the manifest would vouch for the wrong binary.
    const local = sha256(path);
    if (hash !== local) {
      console.error(`\nError: ${name} uploaded as ${hash} but the local wasm hashes to ${local}.`);
      process.exit(1);
    }
    hashes[name] = hash;
    console.log(`  ${name.padEnd(18)} ${hash}  (${sizes[name]} bytes)`);
  }

  // ── 2. Factory ──────────────────────────────────────────────────────
  let factory = typeof args.factory === "string" ? args.factory : null;
  if (factory) {
    console.log(`\n=== Reusing factory ${factory} ===`);
  } else {
    console.log("\n=== Deploying factory ===");
    factory = stellar(["contract", "deploy", "--wasm-hash", hashes.factory, ...net]);
    console.log(`  factory: ${factory}`);
    invoke(factory, "initialize", "--admin", admin);
  }

  // ── 3. Metadata registry ────────────────────────────────────────────
  // deploy_token writes every launch into the registry in the same
  // invocation and reverts with MetadataRegistryNotSet without one.
  console.log("\n=== Metadata registry ===");
  let registry = parseJson(read(factory, "get_metadata_registry").out);
  if (typeof registry === "string" && registry.startsWith("C")) {
    console.log(`  already set: ${registry}`);
  } else {
    registry = stellar(["contract", "deploy", "--wasm-hash", hashes.metadata_registry, ...net]);
    console.log(`  registry: ${registry}`);
    invoke(registry, "initialize", "--admin", admin, "--factory", factory);
    invoke(factory, "set_metadata_registry", "--registry", registry);
  }

  // ── 4. Token wasm hash: propose → (delay) → accept ──────────────────
  console.log("\n=== Token wasm hash ===");
  const current = read(factory, "get_token_wasm_hash");
  const currentHash = current.ok ? String(parseJson(current.out)) : null;
  let tokenReady = currentHash === hashes.token;
  let dueLedger = null;

  if (tokenReady) {
    console.log(`  in force: ${currentHash}`);
  } else {
    const pending = parseJson(read(factory, "pending_token_wasm_hash").out);
    const pendingHash = Array.isArray(pending) ? pending[0] : null;

    if (pendingHash !== hashes.token) {
      invoke(factory, "propose_token_wasm_hash", "--wasm_hash", hashes.token);
    }
    const proposal = parseJson(read(factory, "pending_token_wasm_hash").out);
    dueLedger = Array.isArray(proposal) ? proposal[1] : null;

    // Simulate first: a not-yet-due accept fails with WasmChangeNotDue and
    // costs nothing, so the real call only goes out when it will succeed.
    if (read(factory, "accept_token_wasm_hash").ok) {
      invoke(factory, "accept_token_wasm_hash");
      tokenReady = true;
    } else {
      console.log(`  proposed ${hashes.token}`);
      console.log(`  acceptable from ledger ${dueLedger} (~6 hours after proposing)`);
    }
  }

  // ── 5. Manifest ─────────────────────────────────────────────────────
  console.log("\n=== Updating contracts/wasm-manifest.json ===");
  const manifestPath = resolve(ROOT, "contracts/wasm-manifest.json");
  let manifest = {};
  try { manifest = JSON.parse(readFileSync(manifestPath, "utf-8")); } catch { /* first run */ }

  const rustVersion = execFileSync("rustc", ["--version"], { encoding: "utf-8" }).trim().split(" ")[1];
  for (const name of CONTRACTS) {
    const entry = manifest[name] ?? { latest: "v1.0.0", versions: {} };
    const version = entry.latest ?? "v1.0.0";
    const existing = entry.versions?.[version] ?? {};
    entry.versions = {
      ...entry.versions,
      [version]: {
        ...existing,
        wasm_hash: hashes[name],
        source_tag: version,
        wasm_bytes: sizes[name],
        // Per-network, because a hash is only meaningful next to the network
        // it was uploaded to.
        networks: { ...(existing.networks ?? {}), [network]: hashes[name] },
      },
    };
    entry.build_info = {
      sdk_version: "27.0.6",
      rust_version: rustVersion,
      target: "wasm32v1-none",
      profile: "release",
    };
    manifest[name] = entry;
  }
  // Read by the frontend's verifyFactory: the configured factory address must
  // be this one, and its on-chain wasm must be this hash.
  manifest.factory.deployments = {
    ...(manifest.factory.deployments ?? {}),
    [network]: { address: factory, wasm_hash: hashes.factory, metadata_registry: registry },
  };
  const manifestJson = JSON.stringify(manifest, null, 2) + "\n";
  writeFileSync(manifestPath, manifestJson);
  // The frontend bundles its own copy (see app/api/wasm-manifest/route.ts);
  // CI fails if the two ever differ.
  writeFileSync(resolve(ROOT, "frontend/lib/wasm-manifest.json"), manifestJson);

  const envKey = `NEXT_PUBLIC_FACTORY_ADDRESS_${network.toUpperCase()}`;
  const rerun = `node scripts/bootstrap-network.mjs --network ${network} --source ${source} --factory ${factory} --skip-build`;
  console.log(`
=== ${network}: ${tokenReady ? "ready" : "waiting on the token wasm delay"} ===

Factory:   ${factory}
Registry:  ${registry}
Token:     ${hashes.token}

Add to frontend/.env.local (and your hosting env):

  ${envKey}=${factory}
${tokenReady ? `
Then launch a token with:

  node scripts/deploy-token.mjs --network ${network} --source ${source} \\
    --name "My Token" --symbol MTK --supply 1000000
` : `
The factory cannot launch tokens until the proposal is accepted. After
ledger ${dueLedger}, run:

  ${rerun}
`}`);
}

main();
