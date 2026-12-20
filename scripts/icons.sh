#!/usr/bin/env bash
# Draws every app icon, launch picture and store picture from the brand's own
# drawings. Run it again after a brand change, look at the pictures, and commit
# them. Needs rsvg-convert (librsvg) and a plutos-os checkout, for its brand/
# folder and the font of the logo's letters:
#   PLUTOS_OS_DIR=../plutos-os scripts/icons.sh
# Two more are kept by hand, in Android's own format: launch_mark.xml and
# ic_notification.xml in android/app/src/main/res/drawable/.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
os="$(cd "${PLUTOS_OS_DIR:?set PLUTOS_OS_DIR to a plutos-os checkout (for brand/)}" && pwd)"
font="$os/desktop/fonts/unbounded"
# Without it the letters would come out in some other font.
[ -f "$font/Unbounded-VF.ttf" ] || { echo "icons.sh: no Unbounded font in $font" >&2; exit 1; }
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

# PANGOCAIRO_BACKEND=fc makes a Mac look fonts up through fontconfig too.
export FONTCONFIG_FILE="$tmp/fonts.conf" PANGOCAIRO_BACKEND=fc
echo "<?xml version=\"1.0\"?><fontconfig><dir>$font</dir><cachedir>$tmp/cache</cachedir></fontconfig>" >"$FONTCONFIG_FILE"

BLUE="#1F4FC4" # plutos_blue in android/app/src/main/res/values/colors.xml

png() { # NAME WIDTH HEIGHT FILE
  rsvg-convert -w "$2" -h "$3" -o "$4" "$tmp/$1.svg"
}
svg() { # NAME VIEWBOX: the drawing itself comes in on stdin
  { echo "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"$2\">"; cat; echo "</svg>"; } >"$tmp/$1.svg"
}
inside() { # NAME: what one of the brand's drawings holds
  sed -e 's/<svg[^>]*>//' -e 's|</svg>||' "$os/brand/$1.svg"
}

# The p alone, in white. The brand draws it 88 units high around 53, 54.
mark() { # NAME SIDE SCALE: in the middle of a square
  local half
  half="$(awk -v side="$2" 'BEGIN { print side / 2 }')"
  { echo "<g transform=\"translate($half $half) scale($3) translate(-53 -54)\">"; inside plutos-mark-white; echo "</g>"; } | svg "$1" "0 0 $2 $2"
}

# The whole word in white, cut to its letters: 430.7 by 115.36 units, the shape
# of 112 by 30 points.
WORD="46 1.1 430.7 115.36"
word() { inside plutos-lockup-on-dark | sed 's/#F2F4F8/#FFFFFF/g'; }

# iPhone: the icon as a full square; the phone rounds it. The store refuses an
# alpha channel, and rsvg-convert writes none for a picture that is all opaque.
ios="$here/ios/Plutos/Images.xcassets"
inside plutos-app-icon | sed -E 's/ rx="[0-9]+"//' | svg icon "0 0 1024 1024"
png icon 1024 1024 "$ios/AppIcon.appiconset/AppIcon.png"

# The launch screen: the p, 80 of 96 points high, on the sky (LaunchSky).
mark launch 96 0.90909
for n in 1 2 3; do png launch $((96 * n)) $((96 * n)) "$ios/LaunchMark.imageset/LaunchMark@${n}x.png"; done

# Android: an adaptive icon is 108 units wide, and only the circle of 66 in its
# middle always shows; the p fits in one of 53. Themed icons use the one-colour
# layer. The blue behind the p is a colour, plutos_blue.
mark layer 108 0.5
res="$here/android/app/src/main/res"
for d in mdpi:108 hdpi:162 xhdpi:216 xxhdpi:324 xxxhdpi:432; do
  for layer in foreground monochrome; do
    png layer "${d#*:}" "${d#*:}" "$res/mipmap-${d%%:*}/ic_launcher_$layer.png"
  done
done

# Google Play's own icon: 512, a full square (Play rounds it). Play asks for a
# PNG with an alpha channel, so one corner pixel is a hair short of opaque.
inside plutos-app-icon |
  sed "s|<rect width=\"1024\"[^>]*/>|<path d=\"M2 0H1024V1024H0V2H2Z\" fill=\"$BLUE\"/><rect width=\"2\" height=\"2\" fill=\"$BLUE\" fill-opacity=\".99\"/>|" |
  svg play "0 0 1024 1024"
png play 512 512 "$here/store/play-icon-512.png"

# Google Play's feature graphic, 1024 by 500: the app's hill on its side, with
# the word in the empty sky. The sky is pale there, so a soft shade from the
# left keeps the letters easy to read. (rsvg-convert only loads a picture that
# lies beside the drawing.)
cp "$here/assets/hill/wide-day.jpg" "$tmp/"
{
  echo '<image href="wide-day.jpg" x="-206" y="-110" width="1230" height="692"/>'
  echo '<linearGradient id="shade"><stop stop-color="#123A88" stop-opacity=".66"/><stop offset=".75" stop-color="#123A88" stop-opacity="0"/></linearGradient>'
  echo '<rect width="1024" height="500" fill="url(#shade)"/>'
  echo "<svg x=\"72\" y=\"146\" width=\"440\" height=\"118\" viewBox=\"$WORD\">"; word; echo "</svg>"
} | svg feature "0 0 1024 500"
png feature 1024 500 "$here/store/play-feature-1024x500.png"

# The word on the app's first screen, 112 points wide. At this size the brand
# draws the heart larger, or it closes up (brand/README.md).
word | sed 's/scale(1\.5)/scale(1.8)/' | svg word "$WORD"
for n in 1 2 3; do
  at="@${n}x"
  [ "$n" = 1 ] && at=""
  png word $((112 * n)) $((30 * n)) "$here/assets/word$at.png"
done
