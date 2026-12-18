#!/usr/bin/env bash
# Regenerates the practice media in public/media from the stills in src/assets/images.
# Video: 640x360 H.264 @ 24 fps, keyframe every 12 frames (fast seeking), slow push-in,
# with the SOURCE timecode burned in so seeking/sync can be verified by eye.
# Audio: synthesized AAC (no third-party recordings). Requires ffmpeg with libx264 + drawtext.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
IMG="$ROOT/src/assets/images"
OUT="$ROOT/public/media"
FONT="${FONT:-/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf}"
mkdir -p "$OUT"

video() { # name image seconds
  local name=$1 img=$2 secs=$3 frames=$(( $3 * 24 ))
  ffmpeg -y -loglevel error -loop 1 -i "$IMG/$img" -t "$secs" -filter_complex \
    "scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720,\
zoompan=z='1+0.12*on/${frames}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=640x360:fps=24,\
drawtext=fontfile=${FONT}:text='${name}  SRC %{pts\:hms}  F%{frame_num}':x=12:y=h-30:fontsize=16:fontcolor=white:box=1:boxcolor=black@0.55:boxborderw=6" \
    -an -c:v libx264 -preset slow -crf 30 -pix_fmt yuv420p -g 12 -keyint_min 12 -sc_threshold 0 \
    -movflags +faststart "$OUT/$name.mp4"
}

video interview  clip_interview_studio_1797583858404.jpg 12
video city       clip_city_timelapse_1797583856647.jpg 8
video coffee     clip_coffee_broll_1797583856141.jpg 6
video mountain   clip_mountain_drone_1797583857642.jpg 9
video runner     clip_neon_runner_1797583856111.jpg 7

aac() { ffmpeg -y -loglevel error -f lavfi -i "$1" -t "$2" -ac 1 -ar 48000 -c:a aac -b:a 96k -movflags +faststart "$OUT/$3.m4a"; }

# Dialogue: syllable-like modulated voice band, with a true silent pause from 3.5s to 6.0s.
aac "aevalsrc='if(between(t,3.5,6.0),0,0.35*sin(2*PI*(150+30*sin(2*PI*0.7*t))*t)*(0.55+0.45*sin(2*PI*4.3*t))*(0.6+0.4*sin(2*PI*0.37*t)))':s=48000" 12 dialogue
# Music bed: soft A-minor pad with slow tremolo.
aac "aevalsrc='0.12*(sin(2*PI*220*t)+0.8*sin(2*PI*261.63*t)+0.7*sin(2*PI*329.63*t))*(0.75+0.25*sin(2*PI*0.5*t))':s=48000" 24 music
# Whoosh: band-passed noise swell.
ffmpeg -y -loglevel error -f lavfi -i "anoisesrc=d=2:c=pink:a=0.6" -af "bandpass=f=900:w=600,afade=t=in:d=0.9,afade=t=out:st=1.0:d=1.0" \
  -ac 1 -ar 48000 -c:a aac -b:a 96k "$OUT/whoosh.m4a"
ls -la "$OUT"
