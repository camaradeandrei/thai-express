#!/bin/sh
# Assemble la version en un seul fichier (pour claude.ai / hébergement mobile) : dist/thai-express.html
cd "$(dirname "$0")" || exit 1
mkdir -p dist
OUT=dist/thai-express.html
{
  echo '<title>Thaï Express</title>'
  echo '<meta name="claude:viewport-fit-sides" content="cover">'
  echo '<meta name="theme-color" content="#7b2cbf">'
  echo '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Nunito:wght@400;600;700;800;900&family=Noto+Sans+Thai:wght@400;600;700&display=swap">'
  echo '<style>'
  cat styles.css
  echo '</style>'
  echo '<div id="app"></div>'
  echo '<canvas id="confetti"></canvas>'
  echo '<script>'
  cat data.js
  echo
  cat stories.js
  echo '</script>'
  echo '<script>'
  cat app.js
  echo '</script>'
} > "$OUT"
echo "OK → $OUT ($(wc -c < "$OUT") octets)"
