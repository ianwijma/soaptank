#!/bin/sh
# Render the single-bubble test for the three looks and put them side by side.
# usage: sh run_single.sh <outdir> [bg.png] [res] [samples] [pair]
D="$1"
HERE=$(dirname "$0")
for L in L1 L2 L3; do
  blender -b -P "$HERE/single.py" -- "$L" "$D/one-$L.png" "${2:-}" "${3:-500}" "${4:-64}" "${5:-}" > "$D/log-$L.txt" 2>&1
  grep -E "RENDERED|Error" "$D/log-$L.txt" | grep -v CUEW
done
python3 "$HERE/side.py" "$D/one.png" "$D/one-L1.png" "$D/one-L2.png" "$D/one-L3.png"
