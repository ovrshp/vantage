#!/bin/sh
# Bump the cache-busting version on the page's own files (run before committing front-end changes)
cd "$(dirname "$0")/.." && v=$(date +%s) && sed -i -E "s/(app\.css|app\.js|basemap\.js|same-story\.js|satphoto\.js|news-tab\.js|power\.js|cameras\.js|wars\.js|command\.js|briefing\.js|config\.js|data\/data\.js|data\/icons\.js)(\?v=[0-9]+)?\"/\1?v=$v\"/g" index.html \
  && sed -i -E "s/(from '\.[^'?]*\.js)(\?v=[0-9]+)?'/\1?v=$v'/g" incidents/*.js incidents/adapters/*.js && sed -i -E "s/(import\('\.\/incidents\/index\.js)(\?v=[0-9]+)?'/\1?v=$v'/" app.js
