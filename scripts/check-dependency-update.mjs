#!/usr/bin/env node
/**
 * Refuse a package.json / package-lock.json / Cargo.lock set that changes more than versions.
 * Run by update-dependencies.yml on files produced by a job that ran package code,
 * so both are parsed as JSON (the way npm reads them) and checked field by field.
 *
 * Usage: node scripts/check-dependency-update.mjs   (compares with HEAD)
 */
import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';

const REGISTRY = 'https://registry.npmjs.org/';
// A plain semver range: no git, URL, file, tag or alias specs.
const COMPARATOR = String.raw`[~^<>=]*\s*v?(?:\d+|[xX*])(?:\.(?:\d+|[xX*])){0,2}(?:-[\w.-]+)?(?:\+[\w.-]+)?`;
const RANGE = new RegExp(
  `^\\s*${COMPARATOR}(?:(?:\\s*\\|\\|\\s*|\\s+(?:-\\s+)?)${COMPARATOR})*\\s*$`,
);
// An npm alias such as `npm:string-width@^4.2.0` still resolves from the registry.
const isRange = (spec) => typeof spec === 'string' && RANGE.test(spec.replace(/^npm:(?:@[\w.-]+\/)?[\w.-]+@/, ''));
const GROUPS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'];

const fail = (message) => {
  console.error(`::error::${message}`);
  process.exit(1);
};

const before = JSON.parse(execSync('git show HEAD:package.json', { encoding: 'utf8' }));
const after = JSON.parse(readFileSync('package.json', 'utf8'));

for (const group of GROUPS) {
  const names = (pkg) => Object.keys(pkg[group] ?? {}).join();
  if (names(before) !== names(after)) fail(`package.json: ${group} lists different packages`);
  for (const [name, range] of Object.entries(after[group] ?? {})) {
    if (typeof range !== 'string' || !RANGE.test(range)) {
      fail(`package.json: ${name} has a non-semver spec ${JSON.stringify(range)}`);
    }
  }
  before[group] = after[group] = null;
}
if (JSON.stringify(before) !== JSON.stringify(after)) fail('package.json changed beyond versions');

const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
for (const [path, entry] of Object.entries(lock.packages ?? {})) {
  if (path === '') continue;
  if (entry.link || entry.inBundle) {
    fail(`package-lock.json: ${path} is linked or bundled`);
  }
  if (typeof entry.resolved !== 'string' || !entry.resolved.startsWith(REGISTRY)) {
    fail(`package-lock.json: ${path} is not resolved from the npm registry`);
  }
  // The tarball must belong to the package the lockfile names: the last
  // node_modules segment is the name, the URL path is `<name>/-/<file>.tgz`.
  const name = entry.name ?? path.split('node_modules/').at(-1);
  if (!entry.resolved.slice(REGISTRY.length).startsWith(`${name}/-/`)) {
    fail(`package-lock.json: ${path} resolves to a different package than ${name}`);
  }
  for (const group of ['dependencies', 'optionalDependencies', 'peerDependencies']) {
    for (const [dependency, range] of Object.entries(entry[group] ?? {})) {
      if (!isRange(range)) {
        fail(`package-lock.json: ${path} depends on ${dependency} by ${JSON.stringify(range)}`);
      }
    }
  }
  if (typeof entry.integrity !== 'string' || !entry.integrity.startsWith('sha512-')) {
    fail(`package-lock.json: ${path} has no sha512 integrity hash`);
  }
}
for (const key of Object.keys(lock)) {
  if (!['name', 'version', 'lockfileVersion', 'requires', 'packages'].includes(key)) {
    fail(`package-lock.json: unexpected top-level field ${key}`);
  }
}

// Cargo.toml is not an artifact file; Cargo.lock may only list crates.io crates
// (plus the local package, which has no source) with a checksum.
const cargoLock = readFileSync('src-tauri/Cargo.lock', 'utf8');
for (const block of cargoLock.split('\n[[package]]').slice(1)) {
  const name = /^name = "([^"]+)"/m.exec(block)?.[1];
  const source = /^source = "([^"]+)"/m.exec(block)?.[1];
  if (source === undefined) continue;
  if (source !== 'registry+https://github.com/rust-lang/crates.io-index') {
    fail(`src-tauri/Cargo.lock: ${name} does not come from crates.io`);
  }
  if (!/^checksum = "[0-9a-f]{64}"$/m.test(block)) fail(`src-tauri/Cargo.lock: ${name} has no checksum`);
}
console.log('Dependency update changes versions only.');
