#!/usr/bin/env bash
# Kora Learning installer for macOS and Linux.
#   curl -fsSL https://koramind.space/install.sh | bash
# Finds your Obsidian vaults, downloads the plugin from koramind.space and enables it.
# Touches only <vault>/.obsidian/plugins/kora-learning/ and <vault>/.obsidian/community-plugins.json. No admin rights.
set -u

ZIP_URL="${KORA_ZIP_URL:-https://koramind.space/download/kora-learning.zip}"
PLUGIN_ID="kora-learning"

# When piped (curl | bash) read answers from the terminal.
if [ -t 0 ]; then IN=/dev/stdin; elif (exec </dev/tty) 2>/dev/null; then IN=/dev/tty; else IN=/dev/stdin; fi

L=en
for loc in "${LANGUAGE:-}" "${LC_ALL:-}" "${LC_MESSAGES:-}" "${LANG:-}"; do
  case "$loc" in ru*|RU*) L=ru; break ;; esac
done
t() { if [ "$L" = ru ]; then printf '%s' "$1"; else printf '%s' "$2"; fi; }
say() { printf '%s\n' "$(t "$1" "$2")"; }
ask() { local a=""; printf '%s' "$1" >&2; IFS= read -r a < "$IN" || a=""; printf '%s' "$a"; }

say "Установка Kora Learning для Obsidian" "Installing Kora Learning for Obsidian"
echo

# ---- find vaults
CONFIGS=()
case "$(uname -s)" in
  Darwin) CONFIGS+=("$HOME/Library/Application Support/obsidian/obsidian.json") ;;
  *) CONFIGS+=("$HOME/.config/obsidian/obsidian.json"
               "$HOME/.var/app/md.obsidian.Obsidian/config/obsidian/obsidian.json"
               "$HOME/snap/obsidian/current/.config/obsidian/obsidian.json") ;;
esac
[ -n "${XDG_CONFIG_HOME:-}" ] && CONFIGS+=("$XDG_CONFIG_HOME/obsidian/obsidian.json")

PY=""
for c in python3 python; do command -v "$c" >/dev/null 2>&1 && { PY="$c"; break; }; done

VAULTS=()
if [ -n "$PY" ]; then
  while IFS= read -r p; do [ -n "$p" ] && VAULTS+=("$p"); done < <(
    "$PY" - "${CONFIGS[@]}" <<'PYEOF'
import json, os, sys
seen = set()
for f in sys.argv[1:]:
    try:
        with open(f, encoding="utf-8") as fh:
            data = json.load(fh)
    except Exception:
        continue
    for v in (data.get("vaults") or {}).values():
        p = v.get("path") if isinstance(v, dict) else None
        if p and os.path.isdir(p) and p not in seen:
            seen.add(p)
            print(p)
PYEOF
  )
fi

TARGETS=()
if [ "${#VAULTS[@]}" -eq 1 ]; then
  TARGETS=("${VAULTS[0]}")
  say "Найдено хранилище: ${VAULTS[0]}" "Found vault: ${VAULTS[0]}"
elif [ "${#VAULTS[@]}" -gt 1 ]; then
  say "Найдены хранилища Obsidian:" "Found Obsidian vaults:"
  i=1; for v in "${VAULTS[@]}"; do printf '  %d) %s\n' "$i" "$v"; i=$((i+1)); done
  printf '  a) %s\n' "$(t 'все' 'all')"
  printf '  p) %s\n' "$(t 'указать путь вручную' 'enter a path manually')"
  ans="$(ask "$(t 'Куда установить? [номер, a или p]: ' 'Where to install? [number, a or p]: ')")"
  case "$ans" in
    a|A|all|все|Все) TARGETS=("${VAULTS[@]}") ;;
    p|P) ;;
    ''|*[!0-9]*) say "Не понял выбор." "Did not understand the choice."; exit 1 ;;
    *) if [ "$ans" -ge 1 ] && [ "$ans" -le "${#VAULTS[@]}" ]; then TARGETS=("${VAULTS[$((ans-1))]}"); else say "Нет такого номера." "No such number."; exit 1; fi ;;
  esac
fi

if [ "${#TARGETS[@]}" -eq 0 ]; then
  [ "${#VAULTS[@]}" -eq 0 ] && say "Не удалось найти хранилища Obsidian автоматически." "Could not find Obsidian vaults automatically."
  p="$(ask "$(t 'Введите путь к папке хранилища Obsidian: ' 'Enter the path to your Obsidian vault folder: ')")"
  p="${p/#\~/$HOME}"
  [ -d "$p" ] || { say "Такой папки нет: $p" "No such folder: $p"; exit 1; }
  TARGETS=("$p")
fi

# ---- download
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
say "Скачиваю плагин с koramind.space…" "Downloading the plugin from koramind.space…"
if command -v curl >/dev/null 2>&1; then curl -fsSL "$ZIP_URL" -o "$TMP/kora.zip" || { say "Не удалось скачать плагин." "Could not download the plugin."; exit 1; }
elif command -v wget >/dev/null 2>&1; then wget -q "$ZIP_URL" -O "$TMP/kora.zip" || { say "Не удалось скачать плагин." "Could not download the plugin."; exit 1; }
else say "Нужен curl или wget." "curl or wget is required."; exit 1; fi

mkdir -p "$TMP/x"
if command -v unzip >/dev/null 2>&1; then unzip -q "$TMP/kora.zip" -d "$TMP/x"
elif [ -n "$PY" ]; then "$PY" -m zipfile -e "$TMP/kora.zip" "$TMP/x"
else say "Нужен unzip или python3." "unzip or python3 is required."; exit 1; fi
SRC="$TMP/x/$PLUGIN_ID"
[ -f "$SRC/main.js" ] && [ -f "$SRC/manifest.json" ] || { say "Архив повреждён." "The archive is damaged."; exit 1; }

add_to_list() { # $1 = community-plugins.json
  local f="$1"
  if [ -n "$PY" ]; then
    "$PY" - "$f" "$PLUGIN_ID" <<'PYEOF'
import json, os, sys
f, pid = sys.argv[1], sys.argv[2]
lst = []
if os.path.exists(f):
    with open(f, encoding="utf-8") as fh:
        txt = fh.read().strip()
    if txt:
        lst = json.loads(txt)
    if not isinstance(lst, list):
        sys.exit("community-plugins.json is not a list")
if pid not in lst:
    lst.append(pid)
tmp = f + ".kora-tmp"
with open(tmp, "w", encoding="utf-8") as fh:
    json.dump(lst, fh, ensure_ascii=False, indent=2)
    fh.write("\n")
os.replace(tmp, f)
PYEOF
  else
    # No python: simple text handling that keeps existing entries.
    if [ ! -s "$f" ]; then printf '[\n  "%s"\n]\n' "$PLUGIN_ID" > "$f"; return; fi
    grep -q "\"$PLUGIN_ID\"" "$f" && return
    if grep -Eq '^[[:space:]]*\[[[:space:]]*\][[:space:]]*$' "$f"; then printf '[\n  "%s"\n]\n' "$PLUGIN_ID" > "$f"; return; fi
    awk -v pid="$PLUGIN_ID" '
      { lines[NR] = $0 }
      END {
        last = 0
        for (i = NR; i >= 1; i--) if (lines[i] ~ /"/) { last = i; break }
        for (i = 1; i <= NR; i++) {
          if (i == last) sub(/"[[:space:]]*$/, "\",", lines[i])
          print lines[i]
          if (i == last) print "  \"" pid "\""
        }
      }' "$f" > "$f.kora-tmp" && mv "$f.kora-tmp" "$f"
  fi
}

NAMES=()
for V in "${TARGETS[@]}"; do
  D="$V/.obsidian/plugins/$PLUGIN_ID"
  mkdir -p "$D"
  for file in main.js manifest.json styles.css; do [ -f "$SRC/$file" ] && cp "$SRC/$file" "$D/$file"; done
  add_to_list "$V/.obsidian/community-plugins.json" || { say "Не удалось обновить community-plugins.json в $V" "Could not update community-plugins.json in $V"; exit 1; }
  say "Установлено в: $D" "Installed to: $D"
  NAMES+=("$(basename "$V")")
done

echo
say "Готово! Перезапустите Obsidian (или выполните «Reload app without saving») и убедитесь, что безопасный режим (Restricted mode) выключен: Settings → Community plugins." \
    "Done! Restart Obsidian (or run \"Reload app without saving\") and make sure Restricted mode is off: Settings → Community plugins."
say "Затем откройте Settings → Kora Learning и выберите свой API-ключ или режим Kora с бесплатным стартом." \
    "Then open Settings → Kora Learning and choose your own API key or Kora mode with a free start."

if [ "${#NAMES[@]}" -eq 1 ]; then
  ans="$(ask "$(t 'Открыть это хранилище в Obsidian? [y/N]: ' 'Open this vault in Obsidian? [y/N]: ')")"
  case "$ans" in
    y|Y|yes|д|Д|да|Да)
      enc="$(printf '%s' "${NAMES[0]}" | { if [ -n "$PY" ]; then "$PY" -c 'import sys,urllib.parse;print(urllib.parse.quote(sys.stdin.read(),safe=""))'; else cat; fi; })"
      url="obsidian://open?vault=$enc"
      if command -v open >/dev/null 2>&1; then open "$url" >/dev/null 2>&1 || true
      elif command -v xdg-open >/dev/null 2>&1; then xdg-open "$url" >/dev/null 2>&1 || true; fi ;;
  esac
fi
