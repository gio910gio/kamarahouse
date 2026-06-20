# React + Vite

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

## Supabase

1. Copy `.env.example` to `.env.local`.
2. Fill in `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` from your Supabase project settings.
3. Use the shared client from `src/lib/supabaseClient.js`.

Example:

```js
import { getSupabaseClient } from './lib/supabaseClient';

const supabase = getSupabaseClient();
const { data, error } = await supabase.from('orders').select('*');
```

### Database migrations

The first Supabase schema lives in `supabase/migrations/20260530170000_init_kamara_house.sql`.

For automatic setup, fill `.env.db.local` locally with `SUPABASE_DB_PASSWORD` or a full `SUPABASE_DB_URL`, then run:

```powershell
.\scripts\apply-supabase-db.ps1
```

### RS.GE lookup

The client form uses the `rs-org-info` Supabase Edge Function to fetch organization name, address, and VAT payer status by identification number.

Set these Supabase secrets before deploying the function:

```powershell
supabase secrets set RS_EAPI_USER=your_rs_user RS_EAPI_PASS=your_rs_password
supabase functions deploy rs-org-info
```

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the ESLint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and [`typescript-eslint`](https://typescript-eslint.io) in your project.
