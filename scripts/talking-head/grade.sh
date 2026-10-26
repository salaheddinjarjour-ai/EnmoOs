#!/usr/bin/env bash
# The look: the curtain pushed down into a deep violet with a falloff around the speaker (graded
# apart from him through his matte), the speaker with a touch of contrast and warmth.
# Usage (WSL): grade.sh <edit.mp4> <mask.mkv> <subject.mkv> <out dir>
# Writes <out>/graded.mp4 (the base) and <out>/subject.webm (the graded speaker with alpha, VP9).
set -euo pipefail
EDIT=$1; MASK=$2; SUBJECT=$3; OUT=$4
mkdir -p "$OUT"
# A radial falloff: bright behind the head, dark at the edges and the floor.
ffmpeg -nostdin -v error -y -f lavfi -i "color=black:s=1080x1920,format=gray" \
  -vf "geq=lum='255*clip(1.25-hypot((X-540)/620,(Y-700)/1050),0,1)'" -frames:v 1 "$OUT/falloff.png"
BG="curves=master='0/0 0.4/0.2 0.8/0.52 1/0.68',eq=saturation=1.35,colorbalance=rs=-0.04:gs=-0.03:bs=0.05:rm=-0.02:bm=0.05"
FG="curves=master='0/0 0.2/0.17 0.5/0.5 0.8/0.84 1/1',eq=contrast=1.05:saturation=1.06,colorbalance=rm=0.02:bm=-0.01:rh=0.02:bh=-0.02,unsharp=5:5:0.5"
ffmpeg -nostdin -v error -y -i "$EDIT" -i "$SUBJECT" -i "$MASK" -framerate 30 -loop 1 -i "$OUT/falloff.png" \
  -filter_complex "[0:v]$BG,format=gbrp[bgp];[3:v]format=gray,format=gbrp[fp];[bgp][fp]blend=all_mode=multiply:shortest=1,format=yuv420p[bg];[1:v]$FG[s1];[2:v]format=gray[m1];[s1][m1]alphamerge[fg1];[bg][fg1]overlay=format=auto:shortest=1,format=yuv420p[base]" \
  -map "[base]" -map 0:a -c:v libx264 -preset slow -crf 12 -pix_fmt yuv420p -c:a copy -movflags +faststart "$OUT/graded.mp4"
ffmpeg -nostdin -v error -y -i "$SUBJECT" -i "$MASK" \
  -filter_complex "[0:v]$FG[s2];[1:v]format=gray[m2];[s2][m2]alphamerge,format=yuva420p[fgw]" \
  -map "[fgw]" -c:v libvpx-vp9 -pix_fmt yuva420p -crf 16 -b:v 0 -deadline good -cpu-used 4 -row-mt 1 -an "$OUT/subject.webm"
echo "graded: $OUT/graded.mp4 $OUT/subject.webm"
