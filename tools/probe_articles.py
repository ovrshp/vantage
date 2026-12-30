import re, urllib.request
UA = {"User-Agent": "Mozilla/5.0 (compatible; VantageNewsBot/1.0; +https://ovrshp.github.io/vantage/)"}
def get(u):
    try:
        r = urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=40); return r.status, r.read(6_000_000).decode("utf-8", "replace")
    except Exception as e: return 0, repr(e)
for u in ["https://globalvoices.org/feed/", "https://meduza.io/rss/en/all", "https://meduza.io/rss/en/news", "https://theconversation.com/global/articles.atom", "https://theconversation.com/articles.atom?language=en",
          "https://theconversation.com/us/politics/articles.atom", "https://theconversation.com/topics/geopolitics-1143/articles.atom", "https://www.democracynow.org/democracynow.rss", "https://www.democracynow.org/headlines.rss",
          "https://www.thenewhumanitarian.org/rss/all.xml", "https://www.thenewhumanitarian.org/rss.xml", "https://www.whitehouse.gov/news/feed/", "https://www.whitehouse.gov/briefings-statements/feed/", "https://www.whitehouse.gov/presidential-actions/feed/",
          "https://www.state.gov/rss-feed/press-releases/feed/", "https://www.war.gov/DesktopModules/ArticleCS/RSS.ashx?ContentType=1&Site=945&max=10", "https://news.un.org/feed/subscribe/en/news/all/rss.xml",
          "https://www.theguardian.com/open-platform/terms-and-conditions", "https://open-platform.theguardian.com/access/", "https://www.un.org/en/about-us/copyright", "https://www.president.gov.ua/en/rss/news/all.rss"]:
    s, b = get(u)
    items = re.findall(r"<(?:item|entry)\b.*?</(?:item|entry)>", b, re.S)
    print("=" * 8, u, s, len(b), "items", len(items))
    if items: print(max(len(i) for i in items), min(len(i) for i in items)); print(items[0][:2600]); print("...tail...", items[0][-900:])
    elif "<html" in b[:3000].lower(): print(re.sub(r"\s+", " ", re.sub(r"<script.*?</script>|<style.*?</style>|<[^>]+>", " ", b, flags=re.S))[:14000 if "terms" in u or "copyright" in u else 2500])
    else: print(b[:300])
