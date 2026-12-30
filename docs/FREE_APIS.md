# Free APIs for BrandMythus

Status as tested from this machine on 2026-11-18. "Wired" means BrandMythus already uses it.

## Signals: what people are paying attention to

| Source | Key? | Free limit | What it gives | Wired | Notes |
|---|---|---|---|---|---|
| Google Trends RSS `trends.google.com/trending/rss?geo=IN` | No | Fair use | Daily trending searches per country, with traffic + news | ✅ | Most direct demand signal. Country-level only. |
| Wikimedia Pageviews `wikimedia.org/api/rest_v1/metrics/pageviews/top/{lang}.wikipedia/...` | No | 200 req/s | Most-read articles per language: hi, ta, bn, te, kn, ml, mr, gu, pa, as | ✅ | Best free **regional-language** attention signal. Needs a User-Agent with contact info. ~2 day lag. |
| GDELT DOC 2.0 `api.gdeltproject.org/api/v2/doc/doc` | No | 1 req / 5 s | Global news in 65 languages, filter by source country, tone | ✅ | Throttled in code. Returns 429 if hammered. |
| Hacker News Firebase API | No | Unlimited | Global tech culture | ✅ | Weighted low for Indian regions. |
| Mastodon `mastodon.social/api/v1/trends/tags` | No | Fair use | Trending hashtags | ✅ | Weighted low (small, Western). |
| Bluesky `public.api.bsky.app/xrpc/app.bsky.unspecced.getTrendingTopics` | No | Fair use | Trending topics | ✅ | "unspecced" endpoint, so it may change. |
| YouTube Data API v3 `videos?chart=mostPopular&regionCode=IN` | Free key | 10,000 units/day | Trending videos per country, tags, views | ✅ | Strongest India signal after search. Get a key. |
| Reddit OAuth (app-only) | Free app | 100 QPM | Hot posts in r/india, r/chennai, r/kolkata... | ✅ | Anonymous JSON is now blocked (403), so a free "script" app is needed. |
| NewsData.io | Free key | 200 req/day | News incl. Hindi, Tamil, Bengali etc. | ❌ | Good add if GDELT is not enough. |
| GNews | Free key | 100 req/day | News search by country/language | ❌ | |
| Spotify Web API | Free app | Rate limited | Playlists/charts. Note: editorial charts access tightened in 2024 | ❌ | Music mood per region. |

## Calendar and context

| Source | Key? | Free limit | Gives | Wired |
|---|---|---|---|---|
| Nager.Date `date.nager.at/api/v3/PublicHolidays/{year}/{cc}` | No | Unlimited | Public holidays, ~100 countries (**not India**) | ✅ |
| Calendarific | Free key | 500 req/mo | Holidays incl. Indian state festivals | ✅ |
| Built-in playbook moments (`backend/data/playbook.json`) | n/a | n/a | Topical windows per market (festivals, IPL, sales, exams) | ✅ |
| Open-Meteo `api.open-meteo.com/v1/forecast` | No | 10k/day | Weather per city (monsoon, heatwave triggers) | ✅ (`/api/context`) |
| World Bank / data.gov.in | No / free key | Generous | Demographics, income, internet penetration by state | ❌ |
| REST Countries | No | Unlimited | Languages, currencies per country | ❌ |

## LLM: the writers' room, judge and scripts

| Provider | Key? | Free tier | Notes | Wired |
|---|---|---|---|---|
| Google Gemini API | Free key | Generous free tier with rate limits | Good Indic-language output. Default model `gemini-2.5-flash` (set `GEMINI_MODEL`). | ✅ |
| Groq | Free key | Free tier, rate limited | Very fast Llama models | ✅ |
| Ollama (local) | None | Free, your hardware | Private. Quality depends on the model. | ✅ |
| OpenRouter `:free` models | Free key | Daily caps | Many open models | ❌ (OpenAI-compatible; easy to add) |
| Anthropic Claude | Paid | No | Best for cultural nuance and the critic role | ✅ |
| Nothing configured | None | n/a | Rule engine writes structured idea starters from the playbook | ✅ |

## Execution (deploy): free to call, but need accounts

These are free APIs, but they act on real money or real audiences, so BrandMythus keeps them **dry-run** until a human connects an account and approves each action.

| API | Use |
|---|---|
| Meta Marketing API (Facebook/Instagram) | Create and pause campaigns, read insights |
| Google Ads API | Search/YouTube campaigns (developer token required) |
| YouTube Data API (write) | Upload videos and Shorts |
| WhatsApp Business Cloud API | Channel/broadcast messaging (per-conversation fees apply) |
| Instagram Graph API | Publish posts/Reels to a business account, read creator insights |

## Measurement (free / open source)

| Tool | Use |
|---|---|
| Google Meridian / Meta Robyn (open source MMM) | Media-mix modelling without cookies |
| GA4 Data API | Site conversions |
| Google Trends (branded search) | Cheap brand-lift proxy, used with geo holdouts |
