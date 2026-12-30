import re, urllib.request
UA={"User-Agent":"Mozilla/5.0 (compatible; VantageNewsBot/1.0; +https://ovrshp.github.io/vantage/)"}
g=lambda u: urllib.request.urlopen(urllib.request.Request(u,headers=UA),timeout=30).read().decode("utf-8","replace")
print(g("https://www.democracynow.org/robots.txt")[:1500])
for u in ["https://www.democracynow.org/2026/12/29/headlines","https://www.democracynow.org/2026/12/29/cuba_attack_condemnation"]:
    p=g(u); print("=====",u,len(p))
    p=re.sub(r"<script.*?</script>|<style.*?</style>|<svg.*?</svg>","",p,flags=re.S)
    i=p.find("<h1"); print(p[i:i+7000]); 
    for m in re.finditer(r'<div[^>]+(?:id|class)="[^"]*(?:text|transcript|headline|summary)[^"]*"[^>]*>',p): print(m.start(),m[0][:160])
