#!/bin/sh
# Prepares Nextcloud videos for uschi's LED matrix (#75): every video in the
# shared folder gets a 192x128 / 30 fps / no-audio copy in its "uschi"
# subfolder, which uschi plays instead of the original. The Pi then decodes
# almost nothing and the stream is tiny.
#
# Runs in its own service of the Nextcloud compose setup (same image with
# ffmpeg, same volumes, as www-data), every INTERVAL seconds. Only new or
# changed videos are converted; Nextcloud rescans after each one.
#
# Env: NC_OWNER   Nextcloud user who owns the folder (not "uschi")
#      NC_FOLDER  path inside the owner's files, e.g. Share/ThrottelsFPV/Public
#      INTERVAL   seconds between runs (default 600)
set -u
SRC="/var/www/html/data/${NC_OWNER}/files/${NC_FOLDER}"
DST="${SRC}/uschi"

run() {
  mkdir -p "$DST"
  for f in "$SRC"/*; do
    [ -f "$f" ] || continue
    case "$(printf %s "$f" | tr 'A-Z' 'a-z')" in
      *.mp4|*.m4v|*.mov|*.mkv|*.webm|*.avi) ;;
      *) continue ;;
    esac
    name="$(basename "$f")"
    out="${DST}/${name%.*}.mp4"
    [ "$out" -nt "$f" ] && continue
    echo "uschi-transcode: $name"
    tmp="${DST}/.${name%.*}.part.mp4"
    if ffmpeg -nostdin -loglevel error -y -i "$f" -an \
        -vf "fps=30,scale=192:128:force_original_aspect_ratio=decrease:force_divisible_by=2" \
        -c:v libx264 -preset slow -crf 20 -pix_fmt yuv420p -movflags +faststart "$tmp"; then
      mv "$tmp" "$out"
      # rescan after every file: long videos must not hide the finished ones
      php /var/www/html/occ files:scan --path="${NC_OWNER}/files/${NC_FOLDER}/uschi" -q
    else
      rm -f "$tmp"
      echo "uschi-transcode: failed: $name" >&2
    fi
  done
}

while true; do
  run
  sleep "${INTERVAL:-600}"
done
