#!/usr/bin/env bash
# iOS UI approval prints v1.1 (review/ui-qa/finish/PRINTS-v11.md) on the build host's simulator (the mini).
# Heavy job: run it through the queue, e.g.
#   ~/boar/bin/heavy Harbor bash scripts/ios-prints-v11.sh <BOAR.app> <sha> [375|390|both]
# 375 = iPhone SE (3rd generation), 390 = iPhone 13 (fallbacks: 13 mini / 16e when the runtime lacks them).
# Per width: 01 splash (lossless simctl burst), then EN and PT on a fresh install each:
#   02 03 (+04 via the Files picker) -> 05 06 07 09 12 11 -> 10 -> AX-XL pass (07 12 11, then 02 03), suffix _axxl.
# 08 (model error) is not forced: PRINTS-v11 asks for the real OOM path only, so it stays UNKNOWN.
# Models/places enter through the app's Files import when the picker cooperates; otherwise they are APFS
# clones into Documents/ (no extra disk) and 04 is logged as not captured.
# Out: ~/boar/ios-gui/prints/<sha>/<width>/ (PNG named <nn>-<screen>_ios_<en|pt>_<sha>[_axxl].png, run.log, device.txt).
set -uo pipefail
APP=${1:?BOAR.app}; SHA=${2:?sha}; WIDTHS=${3:-both}
export DEVELOPER_DIR=${IOS_DEVELOPER_DIR:-/Applications/Xcode-27.0.0.app/Contents/Developer}
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
FLOWS=${IOS_PRINTS_FLOWS:-$HERE/e2e/flows/prints-ios}
BUNDLE=$(/usr/libexec/PlistBuddy -c "Print :CFBundleIdentifier" "$APP/Info.plist")
M=${IOS_MODELS_DIR:-$HOME/boar/shared-models}; D=${IOS_E2E_DATA:-$HOME/boar/android/e2e-data}
PL=${IOS_PLACES_DIR:-$HOME/boar/shared-data/packs/pinned}
TILE=${IOS_TILE:-$PL/6a30ffe9c81a1c92ab399dac4e90578a24f4eb72d3db0c133cb375ee673e947f/t-N41E012.sqlite}
GAZ=${IOS_GAZETTEER:-$PL/b6771c536efe9b61bff283d4ceadca89c0c4c76e0ec9412f9a0cc981c48b0d15/world-places.sqlite}
MAESTRO=${MAESTRO:-$HOME/.maestro/bin/maestro}
ROOT=${IOS_PRINTS_OUT:-$HOME/boar/ios-gui/prints/$SHA}
FLOOR_GB=${IOS_DISK_FLOOR_GB:-8}
free_gb() { df -g / | awk 'NR==2{print $4}'; }
log() { printf '[ios-prints %s] %s\n' "$(date +%T)" "$*" | tee -a "$ROOT/run.log"; }
mkdir -p "$ROOT"
[ "$(free_gb)" -ge "$FLOOR_GB" ] || { log "free $(free_gb) GB < floor $FLOOR_GB: abort"; exit 1; }
for f in "$M/bge-small-en-v1.5-q8_0.gguf" "$M/Qwen2.5-1.5B-Instruct-Q4_K_M.gguf" "$D/corpus-standard.json" "$D/corpus-full.json" "$TILE" "$GAZ"; do
  [ -f "$f" ] || { log "missing $f"; exit 2; }
done

# UI strings come from the built tree's locale files (IOS_LOCALES), so relabels don't break the flows.
LOC=${IOS_LOCALES:-$HOME/boar-ios-build/src/i18n/locales}
strings() { # strings <en|pt>: KEY=VALUE lines for the flows
  python3 - "$LOC/$1.json" <<'PY'
import json, sys
d = json.load(open(sys.argv[1]))
def g(path):
    v = d
    for k in path.split("."): v = v[k]
    return v
keys = dict(T_START="flows.onboarding.start", T_ESSENTIAL="flows.onboarding.package.essential.name",
    T_CONTINUE="flows.onboarding.continue", T_IMPORT_TITLE="flows.onboarding.importTitle", T_PICK="flows.import.pick",
    T_DONE="flows.onboarding.doneBody", T_OPEN="flows.onboarding.open", T_ASK="chat.composer.placeholder",
    T_MENU="chat.header.menu", T_NEWCHAT="nav.newChat", T_SEND="chat.composer.send", T_STOP="chat.composer.stop",
    T_SETTINGS="nav.settings", T_ASSISTANT="flows.assistant.title", T_RERUN="flows.settings.rerunSetup",
    T_ASK_MODEL="chat.actions.askModel")
for k, path in keys.items(): print(f"{k}={g(path)}")
print("T_SOURCE1=" + g("chat.sources.chip").split("{{title}}")[0].replace("{{n}}", "1"))
PY
}
EN=(); while IFS= read -r l; do EN+=("$l"); done < <(strings en)
PT=(); while IFS= read -r l; do PT+=("$l"); done < <(strings pt)
[ ${#EN[@]} -ge 17 ] && [ ${#PT[@]} -ge 17 ] || { log "locale strings not read from $LOC"; exit 2; }
EN+=(Q_MONSOON="What causes the monsoon?" Q_DECLINE="What happened today in history?" Q_PLACES="best vegan restaurants in Rome")
PT+=(Q_MONSOON="O que causa a monção?" Q_DECLINE="O que aconteceu hoje na história?" Q_PLACES="melhores restaurantes veganos em Roma")
printf '%s\n' "${EN[@]}" "${PT[@]}" > "$ROOT/strings.txt"

RT=$(xcrun simctl list runtimes available | grep -oE 'com\.apple\.CoreSimulator\.SimRuntime\.iOS-[0-9-]+' | sort -V | tail -1)
[ -n "$RT" ] || { log "no iOS simulator runtime"; exit 3; }

device_for() { # device_for <width>: UDID of a BOAR Prints simulator of that width (created on first use)
  local types name t id
  if [ "$1" = 375 ]; then types="iPhone-SE-3rd-generation iPhone-13-mini iPhone-12-mini"; else types="iPhone-13 iPhone-16e iPhone-14"; fi
  for t in $types; do
    name="BOAR Prints $t"
    id=$(xcrun simctl list devices | grep "$name (" | grep -oE '[0-9A-F-]{36}' | head -1)
    [ -n "$id" ] || id=$(xcrun simctl create "$name" "com.apple.CoreSimulator.SimDeviceType.$t" "$RT" 2>/dev/null)
    [ -n "$id" ] && { echo "$id $t"; return 0; }
  done
  return 1
}

container() { xcrun simctl get_app_container "$DEV" "$BUNDLE" data 2>/dev/null; }
fresh_install() {
  xcrun simctl terminate "$DEV" "$BUNDLE" 2>/dev/null; xcrun simctl uninstall "$DEV" "$BUNDLE" 2>/dev/null
  xcrun simctl install "$DEV" "$APP"
}
seed_models() { # APFS clones into Documents/models (catalog filenames, src/models/manifest.ts)
  local d; d="$(container)/Documents/models"; mkdir -p "$d"
  cp -c "$M/bge-small-en-v1.5-q8_0.gguf" "$d/embedding.gguf"
  cp -c "$M/Qwen2.5-1.5B-Instruct-Q4_K_M.gguf" "$d/qwen2.5-1.5b-instruct-q4km.gguf"
}
has_models() { [ -f "$(container)/Documents/models/qwen2.5-1.5b-instruct-q4km.gguf" ]; }
seed_places() { local d; d="$(container)/Documents/poi"; mkdir -p "$d"; cp -c "$GAZ" "$d/world-places.sqlite"; cp -c "$TILE" "$d/$(basename "$TILE")"; }
stage_files() { # clone the setup files into the simulator's Files "On My iPhone" (File Provider local storage)
  local fps; fps=$(find "$HOME/Library/Developer/CoreSimulator/Devices/$DEV/data/Containers/Shared/AppGroup" -maxdepth 2 -type d -name "File Provider Storage" 2>/dev/null | head -1)
  if [ -z "$fps" ]; then xcrun simctl launch "$DEV" com.apple.DocumentsApp >/dev/null 2>&1; sleep 6; xcrun simctl terminate "$DEV" com.apple.DocumentsApp 2>/dev/null
    fps=$(find "$HOME/Library/Developer/CoreSimulator/Devices/$DEV/data/Containers/Shared/AppGroup" -maxdepth 2 -type d -name "File Provider Storage" 2>/dev/null | head -1); fi
  [ -n "$fps" ] || { log "Files local storage not found: import via picker skipped"; return 1; }
  cp -c "$M/bge-small-en-v1.5-q8_0.gguf" "$M/Qwen2.5-1.5B-Instruct-Q4_K_M.gguf" "$D/corpus-standard.json" "$D/corpus-full.json" "$fps/"
}
flow() { # flow <file> <L> <extra env...>
  local f=$1 L=$2; shift 2
  local args=(-e APP_ID="$BUNDLE" -e L="$L" -e SHA="$SHA" -e SUF="" -e AX=0 -e SKIP_IMPORT=0 -e RERUN=0) kv
  if [ "$L" = pt ]; then for kv in "${PT[@]}"; do args+=(-e "$kv"); done; else for kv in "${EN[@]}"; do args+=(-e "$kv"); done; fi
  for kv in "$@"; do args+=(-e "$kv"); done
  local ts; ts=$(date +%s)
  (cd "$OUT" && "$MAESTRO" --device "$DEV" test "$FLOWS/$f" "${args[@]}" --test-output-dir "$OUT/maestro/$L-${f%.yaml}" >> "$OUT/maestro.out" 2>&1)
  local rc=$?; log "$L $f rc=$rc $(( $(date +%s) - ts ))s"
  [ $rc = 0 ] || grep -E "FAILED|not found|Assertion|Element" "$OUT/maestro.out" | tail -3 | tee -a "$ROOT/run.log"
  return $rc
}
splash() { # 01: cold launch, lossless screenshot burst; the frame is picked by eye afterwards
  mkdir -p "$OUT/splash"; xcrun simctl terminate "$DEV" "$BUNDLE" 2>/dev/null
  xcrun simctl launch "$DEV" "$BUNDLE" >/dev/null
  for i in $(seq -w 1 12); do xcrun simctl io "$DEV" screenshot "$OUT/splash/$i.png" >/dev/null 2>&1; done
  xcrun simctl terminate "$DEV" "$BUNDLE" 2>/dev/null
}

for W in $([ "$WIDTHS" = both ] && echo "375 390" || echo "$WIDTHS"); do
  read -r DEV TYPE < <(device_for "$W") || { log "no simulator type for $W pt on $RT"; continue; }
  OUT="$ROOT/$W"; mkdir -p "$OUT"
  xcrun simctl boot "$DEV" 2>/dev/null; xcrun simctl bootstatus "$DEV" -b >/dev/null
  xcrun simctl ui "$DEV" appearance dark; xcrun simctl ui "$DEV" content_size large
  xcrun simctl status_bar "$DEV" override --time 9:41 --batteryState charged --batteryLevel 100 --wifiBars 3 --cellularMode notSupported
  { echo "device $TYPE ($DEV) runtime $RT"; echo "app $APP bundle $BUNDLE sha $SHA"; } > "$OUT/device.txt"
  log "== $W pt: $TYPE, free $(free_gb) GB"
  fresh_install; splash
  for L in en pt; do
    [ "$(free_gb)" -ge "$FLOOR_GB" ] || { log "free $(free_gb) GB < floor: stop"; exit 1; }
    xcrun simctl ui "$DEV" content_size large
    fresh_install
    if stage_files; then flow setup.yaml "$L"; else flow setup.yaml "$L" SKIP_IMPORT=1; fi
    if ! has_models; then
      log "$L: models not imported through Files (04 not captured): fresh install + APFS clones"
      fresh_install; xcrun simctl launch "$DEV" "$BUNDLE" >/dev/null; sleep 3; xcrun simctl terminate "$DEV" "$BUNDLE"
      seed_models
      [ "$L" = pt ] && flow lang-pt.yaml pt
    fi
    flow chat.yaml "$L"
    seed_places; flow places.yaml "$L"
    xcrun simctl ui "$DEV" content_size accessibility-extra-large
    flow chat.yaml "$L" AX=1 SUF=_axxl
    flow rerun-setup.yaml "$L" SUF=_axxl
    xcrun simctl ui "$DEV" content_size large
  done
  xcrun simctl terminate "$DEV" "$BUNDLE" 2>/dev/null; xcrun simctl shutdown "$DEV"
  (cd "$OUT" && for p in *.png; do [ -f "$p" ] && echo "$p $(sips -g pixelWidth -g pixelHeight "$p" | awk '/pixel/{printf "%s ", $2}')"; done) > "$OUT/sizes.txt"
  log "$W pt done: $(ls "$OUT"/*.png 2>/dev/null | wc -l | tr -d ' ') PNG, free $(free_gb) GB"
done
