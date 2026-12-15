#!/usr/bin/env bash
# Copies + compresses the HNNA media into public/media. Re-runnable. Needs ffmpeg.
set -euo pipefail
cd "$(dirname "$0")/.."
E=/Users/sebastian/develop/emai
P=$E/headquarter/projects/PROJ-001-east-side-fab-innovation-project
R=$P/releases/assets
F=$E/headquarter/assets/brand/flyer/media
S=$E/use-cases/thyssenkrupp-sheet-metal-pick-place/dataset-analysis/g1-metal-plates-into-box/sheets
O=public/media
mkdir -p $O/img $O/video $O/uc01 $O/uc02

img() { # src dst maxwidth [quality 2-31, lower=better]
  ffmpeg -y -hide_banner -loglevel error -i "$1" -vf "scale='min($3,iw)':-2:flags=lanczos" -q:v "${4:-4}" "$2"
}
vid() { # src dst width crf [extra ffmpeg input args...]
  local src=$1 dst=$2 w=$3 crf=$4; shift 4
  ffmpeg -y -hide_banner -loglevel error "$@" -i "$src" -an -c:v libx264 -preset slow -crf "$crf" \
    -vf "scale=$w:-2:flags=lanczos,fps=30" -pix_fmt yuv420p -movflags +faststart "$dst"
  ffmpeg -y -hide_banner -loglevel error -ss 0.5 -i "$dst" -frames:v 1 -q:v 5 "${dst%.mp4}.jpg"
}

# --- photography (real) ---
img $F/g1-apfel-east-side-fab.jpg            $O/img/hero-g1-apple-zema.jpg 2000 3
img $E/landing-page/public/images/news/humans-need-not-apply-team.jpg $O/img/team-esf.jpg 1024 3
img $R/g1-edu4-zema.jpg                       $O/img/g1-edu4-zema.jpg 1200
img $F/hnna/vr-teleoperation-zema.jpg         $O/img/vr-teleoperation-zema.jpg 720 3
img $F/hnna/apfel-griff-kopfkamera.jpg        $O/img/head-camera-grasp.jpg 642 3
img $F/hnna/apfel-digitaler-zwilling.jpg      $O/img/digital-twin-apple.jpg 560 3
# --- real vs sim / twin ---
img $P/assets/2026-08-16-real-vs-sim-frames/real-vs-sim-frames.jpg $O/img/real-vs-sim-frames.jpg 1310
img $R/real-vs-sim-v16.jpg                    $O/img/real-vs-sim-v16.jpg 1300
img $R/f17-nvidia-griff-sequenz.jpg           $O/img/grasp-sequence.jpg 1910
img $R/f17-drei-ausgaenge.jpg                 $O/img/three-outcomes.jpg 1704
img $R/digitaler-zwilling-punktwolke.png      $O/img/pointcloud-room.jpg 1150
img $R/g1-pointcloud.jpg                      $O/img/g1-pointcloud.jpg 1600
img $R/strip-pointcloud-live.jpg              $O/img/strip-pointcloud-live.jpg 1600
img $R/strip-simulation-raum.jpg              $O/img/strip-sim-room.jpg 1600
img $R/datensatz-echte-demonstration.jpg      $O/img/strip-real-demo.jpg 1600
img $R/strip-bewegungsuebertragung.png        $O/img/strip-motion-transfer.jpg 1600
img $R/strip-dreamgen-traum.jpg               $O/img/strip-dreamgen.jpg 1600
img $R/vr-teleoperation-sim.jpg               $O/img/vr-teleop-quest.jpg 576
img $R/agent-mode-isaac-warehouse.jpg         $O/img/agent-mode-warehouse.jpg 1280
img $R/abschluss-weltmodell-varianten.png     $O/img/world-model-variants.jpg 1600
img $R/abschluss-datensaetze.png              $O/img/two-worlds-datasets.jpg 1600

# --- UC-01 sheet metal (real head-cam frames; thyssenkrupp approval required) ---
img $S/ep_000156.jpg  $O/uc01/strip-ep156.jpg 1800
img $S/start_00.jpg   $O/uc01/start-grid.jpg 1400
img $S/end_00.jpg     $O/uc01/end-grid.jpg 1400
img $S/batch_000.jpg  $O/uc01/contact-sheet.jpg 1600
img "$(ls $S/cmp_crate_ep000156.png)" $O/uc01/crate-compare.jpg 1400

# --- videos ---
X=$P/assets/2026-08-13-measured-explainer-films
for f in 01-go-to-the-shelf 04-nobody-programs-the-skill 05-will-it-work-here; do
  vid $X/$f.mp4 $O/video/explainer-$f.mp4 540 30
done
# Films 02 and 03: below the camera image (source rows >= 812) these two films show a blurred copy of the scene behind
# the caption cards, which turned into a dark red blur band in front of the red shelves (no coloured blur, Dec 2026).
# On the frames with that layout (frame ranges below, found by the hard edge at row 812) the dark pixels there lose
# their colour; bright text (orange / teal labels) keeps it. Full-frame scene shots are untouched. Same names, durations.
vidband() { # src dst frame-ranges (geq enable expression)
  local band="geq=lum='lum(X,Y)':cb='if(lt(Y,812),cb(X,Y),128+(cb(X,Y)-128)*clip((lum(X,Y)-70)/55,0,1))':cr='if(lt(Y,812),cr(X,Y),128+(cr(X,Y)-128)*clip((lum(X,Y)-70)/55,0,1))'"
  ffmpeg -y -hide_banner -loglevel error -i "$1" -an -c:v libx264 -preset slow -crf 30 \
    -vf "format=yuv444p,${band}:enable='$3',scale=540:-2:flags=lanczos,fps=30,format=yuv420p" -pix_fmt yuv420p -movflags +faststart "$2"
  ffmpeg -y -hide_banner -loglevel error -ss 0.5 -i "$2" -frames:v 1 -q:v 5 "${2%.mp4}.jpg"
}
vidband $X/02-how-far-is-that.mp4 $O/video/explainer-02-how-far-is-that.mp4 'between(n,0,155)+between(n,247,425)+between(n,517,785)'
vidband $X/03-it-was-sure.mp4 $O/video/explainer-03-it-was-sure.mp4 'between(n,0,147)+between(n,223,303)+between(n,387,617)'
vid $P/assets/2026-08-15-isaac-arena-scene-sweep/env-sweep-compare.mp4 $O/video/sim-scene-sweep.mp4 960 28
vid $P/assets/2026-08-15-isaac-arena-real-scene-v2/leapp-realscene-v2-20ep-combined.mp4 $O/video/sim-realscene-v2.mp4 960 29 -ss 0 -t 24
vid $P/assets/2026-08-10-agent-mode-isaac-scan-navigate/neodem-isaac-scan-navigate.mp4 $O/video/agent-mode-scan-navigate.mp4 960 30 -ss 0 -t 30
for f in var-banana-distractor var-green-apple var-two-apples var-wooden-table; do
  vid $P/assets/2026-08-15-cosmos3-apple-variations/$f.mp4 $O/video/cosmos-$f.mp4 640 28
done
du -sh public/media public
