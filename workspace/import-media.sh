#!/usr/bin/env bash
# Replaces an image on the page. Needs ffmpeg.
#   import-media.sh <name> <image>   Writes site/media/<name>.webp and updates its size in index.html
# Files ending in -narrow are the phone versions. Replace those by hand.
set -euo pipefail
cd "$(dirname "$0")/site"
name="${1:?name, such as task}" image="${2:?image file}"
grep -qE "media/$name.webp\" width=" index.html || { echo "index.html has no media/$name.webp" >&2; exit 1; }
ffmpeg -loglevel error -y -i "$image" -vf "scale='min(1400,iw)':-2" -c:v libwebp -quality 86 "media/$name.webp"
IFS=, read -r w h < <(ffprobe -v error -show_entries stream=width,height -of csv=p=0 "media/$name.webp")
sed -E "s#(media/$name.webp\" width=\")[0-9]+(\" height=\")[0-9]+#\1$w\2$h#" index.html >index.tmp
mv index.tmp index.html
echo "media/$name.webp is ${w}x${h}. Check its alt text in index.html."
