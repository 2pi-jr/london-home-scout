# London Home Scout

A private, two-person London rental tracker for importing Rightmove listing text, comparing true property details and balancing journeys to Imperial South Kensington, KCL Guy's Campus and a Chinese church in Soho.

## What is included

- Separate Supabase email accounts with a shared invite-code workspace
- Row-level security: only members of a workspace can read or change its listings
- Rightmove text importer with missing-field warnings rather than invented values
- Shared statuses: Shortlisted, Contacted, Viewing booked, Viewed, Offer made and Rejected
- Rent, deposit, bedrooms, bathrooms, building age, floor, flooring, EPC, council tax, lift, balcony and availability
- TfL journey estimates and one-click live route links
- Nearby supermarket, convenience-shop and Asian-food lookups using OpenStreetMap
- Side-by-side comparison, commute-fairness scoring and research records
- Responsive desktop and mobile layouts

No personal names, emails, passwords, addresses or API secrets are committed to this repository.

## 1. Set up Supabase

1. Open the Supabase project.
2. Go to **SQL Editor → New query**.
3. Copy all of [`supabase/schema.sql`](supabase/schema.sql), paste it and select **Run**.
4. Go to **Project Settings → API** and copy:
   - Project URL
   - Publishable/anon key (not the service-role key)
5. Under **Authentication → URL Configuration**, add the final Vercel URL to the allowed redirect URLs.

The SQL creates the tables, invitation functions, real-time listing updates and row-level security policies.

## 2. Deploy free on Vercel

1. In Vercel select **Add New → Project** and import this GitHub repository.
2. Keep the detected framework as **Vite**.
3. Add these environment variables to Production, Preview and Development:

   - `VITE_SUPABASE_URL` — the Supabase Project URL
   - `VITE_SUPABASE_ANON_KEY` — the Supabase publishable/anon key
   - `TFL_APP_KEY` — optional; add a TfL API key for better journey-API reliability

4. Deploy. Vercel will run `npm run build` and publish the site.

The Supabase anon key is intended for browser applications. Access remains controlled by authentication and the included row-level policies. Never add the database password or `service_role` key to Vercel or GitHub.

## 3. Start the shared search

1. The first person creates an account and a shared search.
2. Copy the invitation code shown on the Overview page.
3. The second person creates their own account and selects **Join with code**.
4. Both people can now add listings and update the same shortlist.

## Local development

```bash
cp .env.example .env.local
npm install
npm run dev
```

Use only placeholder or development values in local files, and never commit `.env.local`.

## Data-source notes

- Rightmove data is parsed only from text a user chooses to paste; the app does not scrape Rightmove.
- Nearby-place data is sourced from OpenStreetMap and depends on contributor coverage.
- TfL estimates may vary by departure time and disruption. Always open the live route link before making a housing decision.
- Imported text is stored with the listing so remove agent names, phone numbers or other details that you do not want in the shared workspace.
