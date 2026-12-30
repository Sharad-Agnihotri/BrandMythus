# Connect Instagram, Facebook and Meta Ads (owner only, once, about 15 minutes)

1. Your Instagram must be a **Business or Creator** account linked to a **Facebook Page**.
2. At **developers.facebook.com** create an app (type: Business) and add the **Instagram Graph API** and **Marketing API** products.
3. In **Business Settings > System users**, make a system user, give it your Page, Instagram account and ad account, and generate a token with
   `instagram_content_publish`, `instagram_manage_insights`, `pages_manage_posts`, `pages_read_engagement` and `ads_management`.
4. Add these lines to `.env`: `META_ACCESS_TOKEN=`, `IG_USER_ID=`, `FB_PAGE_ID=`, `META_AD_ACCOUNT_ID=act_...`
5. Instagram downloads your images from a public link, so the app must be online: set `PUBLIC_BASE_URL=https://your-app-address`.
   On a laptop-only setup, posting can't work.
6. Restart. The cards on the Calendar page turn green.

Other owner settings in `.env`
- `SETUP_CODE=` a long secret, needed once to make the owner account when the app runs on a host (not asked on your own computer)
- `CONTACT_EMAIL=` shown as Contact on the homepage
- `PEXELS_API_KEY=` professional stock photos and video clips in the Edit Room

Forgot the owner's password? On the computer that runs the app: `python run.py reset-password you@example.com`
