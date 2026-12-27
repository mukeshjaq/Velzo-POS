# Velzo Trial (1-Shop Setup for Vercel)

Operating base: **Bengaluru, Karnataka, India** (pilot shop: `0mini-chai`).

## 1. Supabase Setup
1. Create a Supabase project using the nearest India region (`ap-south-1` / Mumbai) for low-latency Bengaluru traffic.
2. Run `supabase/schema.sql` in the SQL Editor.
3. Create a **Public** Storage bucket named `menu-images`.

## 2. Deploy to Vercel
1. Unzip this folder and push it to a GitHub repository.
2. In Vercel, click **Add New → Project** and import the repository.
3. Add these Environment Variables:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
4. *(Optional)* Under **Settings → Functions**, select `bom1` (nearest India region for Bengaluru traffic).
5. Click **Deploy**.
6. Test `/s/0mini-chai`, `/owner`, and `/admin`.
