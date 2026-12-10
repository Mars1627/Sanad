#!/usr/bin/env bash
# Builds RapidMed.exe: one folder that runs the whole prototype on a Windows PC, without Docker.
#
#   pnpm build:windows                 -> windows/out/RapidMed-Windows.zip (unzip it on the PC and start RapidMed.exe)
#   TARGET=linux pnpm build:windows    -> windows/out/RapidMed-linux/RapidMed (the same launcher for Linux, to test it)
#
# Run it on Linux (or WSL on Windows), from the rapidmed folder, with Node 24.7 or later and zip: the same Node version
# goes inside the .exe. The first build downloads node.exe from nodejs.org (checked against its
# SHA-256 list), PostgreSQL 17 from npm (@embedded-postgres), esbuild and postject; later builds use
# windows/.cache. Nothing here holds a key: RapidMed.exe asks for the Google key on the PC itself.
set -euo pipefail

TARGET=${TARGET:-win}
ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
WIN=$ROOT/windows
OUT=$WIN/out
CACHE=$WIN/.cache
PG_PACKAGE_VERSION=17.12.0-beta.19 # PostgreSQL 17 server programs, as packaged by the embedded-postgres project
NODE_VERSION=$(node -p 'process.version')
SEA_FUSE=NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2

case $TARGET in
  win) DIST=$OUT/RapidMed; EXE=RapidMed.exe; PG_PACKAGE=@embedded-postgres/windows-x64 ;;
  linux) DIST=$OUT/RapidMed-linux; EXE=RapidMed; PG_PACKAGE=@embedded-postgres/linux-x64 ;;
  *) echo "TARGET must be win or linux" >&2; exit 2 ;;
esac
node -e 'const [a, b] = process.versions.node.split(".").map(Number); if (a < 24 || (a === 24 && b < 7)) { console.error("Node 24.7 or later is needed (ML-DSA)"); process.exit(1); }'

say() { printf '\n== %s\n' "$*"; }
mkdir -p "$OUT" "$CACHE"
rm -rf "$DIST"
mkdir -p "$DIST/app/web"

say "1. Build the contracts, the engine and both web apps"
(cd "$ROOT" && pnpm -r build)

say "2. The engine with its production packages, in one flat folder (no links, so it unzips on Windows)"
(cd "$ROOT" && pnpm --config.node-linker=hoisted --filter @rapidmed/engine deploy --prod --legacy "$DIST/app/engine" >/dev/null)
(
  cd "$DIST/app/engine"
  rm -rf src test nest-cli.json tsconfig*.json vitest.config*.ts dist/tsconfig.tsbuildinfo
  rm -rf node_modules/.bin node_modules/@types node_modules/.modules.yaml node_modules/.pnpm*
  # Type declarations, source maps and read-mes are not used at run time (half the files, slow to unzip).
  find node_modules -type f \( -name '*.d.ts' -o -name '*.d.mts' -o -name '*.d.cts' -o -name '*.map' \
    -o \( -name '*.md' ! -iname 'licen*' ! -iname 'copying*' ! -iname 'notice*' \) \) -delete
)
if find "$DIST/app/engine" -type l | grep -q .; then
  echo "The engine folder still has links; Windows cannot unzip them:" >&2
  find "$DIST/app/engine" -type l >&2
  exit 1
fi

say "3. Fake Sanad and the fake maps, each bundled into one file"
for mock in fake-sanad fake-maps; do
  npx --yes esbuild@0.28.2 "$ROOT/mocks/$mock/server.ts" --bundle --platform=node --format=esm --target=node24 \
    --log-level=warning --outfile="$DIST/app/$mock/server.mjs"
done

say "4. The paramedic app and the hospital portal (built files)"
cp -R "$ROOT/apps/paramedic-app/dist" "$DIST/app/web/paramedic-app"
cp -R "$ROOT/apps/portal/dist" "$DIST/app/web/portal"

say "5. PostgreSQL 17 ($PG_PACKAGE@$PG_PACKAGE_VERSION)"
PG_DIR=$CACHE/${PG_PACKAGE//[@\/]/_}-$PG_PACKAGE_VERSION
if [ ! -d "$PG_DIR/package/native" ]; then
  rm -rf "$PG_DIR" && mkdir -p "$PG_DIR"
  (cd "$PG_DIR" && npm pack --silent "$PG_PACKAGE@$PG_PACKAGE_VERSION" >/dev/null && tar -xzf ./*.tgz)
fi
mkdir -p "$DIST/pgsql"
cp -R "$PG_DIR/package/native/bin" "$PG_DIR/package/native/lib" "$PG_DIR/package/native/share" "$DIST/pgsql/"
# Translations of PostgreSQL's messages are not needed (it then answers in English); the wx and
# testplug files belong to other tools and are never loaded by the server.
rm -rf "$DIST/pgsql/share/locale" "$DIST/pgsql/bin"/wx*.dll "$DIST/pgsql/bin/testplug.dll"
if [ "$TARGET" = linux ]; then
  # npm packages cannot hold links, so the package lists the library links to make.
  node -e '
    const fs = require("node:fs"), path = require("node:path");
    const [list, root] = process.argv.slice(1);
    for (const { source, target } of JSON.parse(fs.readFileSync(list, "utf8"))) {
      const link = path.join(root, target.replace(/^native\//, ""));
      fs.rmSync(link, { force: true });
      fs.symlinkSync(path.basename(source), link);
    }' "$PG_DIR/package/native/pg-symlinks.json" "$DIST/pgsql"
fi

say "6. RapidMed.exe: Node.js $NODE_VERSION with the launcher inside (a single executable application)"
cat >"$OUT/sea-config.json" <<JSON
{
  "main": "$WIN/launcher.cjs",
  "output": "$OUT/sea-prep.blob",
  "disableExperimentalSEAWarning": true,
  "useSnapshot": false,
  "useCodeCache": false
}
JSON
node --experimental-sea-config "$OUT/sea-config.json"
if [ "$TARGET" = win ]; then
  NODE_EXE=$CACHE/node-$NODE_VERSION-win-x64.exe
  if [ ! -f "$NODE_EXE" ]; then
    curl -fsSL -o "$CACHE/SHASUMS256-$NODE_VERSION.txt" "https://nodejs.org/dist/$NODE_VERSION/SHASUMS256.txt"
    curl -fsSL -o "$NODE_EXE.part" "https://nodejs.org/dist/$NODE_VERSION/win-x64/node.exe"
    expected=$(awk '$2 == "win-x64/node.exe" { print $1 }' "$CACHE/SHASUMS256-$NODE_VERSION.txt")
    actual=$(node -e 'console.log(require("node:crypto").createHash("sha256").update(require("node:fs").readFileSync(process.argv[1])).digest("hex"))' "$NODE_EXE.part")
    if [ -z "$expected" ] || [ "$expected" != "$actual" ]; then
      echo "node.exe does not match nodejs.org's SHA-256 ($actual)" >&2
      exit 1
    fi
    mv "$NODE_EXE.part" "$NODE_EXE"
  fi
  cp "$NODE_EXE" "$DIST/$EXE"
  node "$WIN/strip-signature.cjs" "$DIST/$EXE"
else
  cp "$(node -p 'process.execPath')" "$DIST/$EXE"
  chmod u+w "$DIST/$EXE"
fi
npx --yes postject@1.0.0-alpha.6 "$DIST/$EXE" NODE_SEA_BLOB "$OUT/sea-prep.blob" --sentinel-fuse "$SEA_FUSE" --overwrite
rm -f "$OUT/sea-prep.blob" "$OUT/sea-config.json"

say "7. Read-me and settings example"
cp "$WIN/README.txt" "$DIST/README.txt"
cp "$WIN/rapidmed.env.example" "$DIST/rapidmed.env.example"
if [ "$TARGET" = win ]; then
  # Windows Notepad and cmd want CRLF line ends.
  node -e 'for (const f of process.argv.slice(1)) { const fs = require("node:fs"); fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace(/\r?\n/g, "\r\n")); }' \
    "$DIST/README.txt" "$DIST/rapidmed.env.example"
  (cd "$OUT" && rm -f RapidMed-Windows.zip && zip -qr -9 RapidMed-Windows.zip RapidMed)
  say "Done: $OUT/RapidMed-Windows.zip ($(du -h "$OUT/RapidMed-Windows.zip" | cut -f1); unzipped $(du -sh "$DIST" | cut -f1))"
else
  say "Done: $DIST/$EXE (unzipped $(du -sh "$DIST" | cut -f1))"
fi
