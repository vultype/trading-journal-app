-- State notifikasi Terminal / Mapping (server-only).
-- Aman dijalankan berulang (idempotent). Jalankan sekali di Supabase SQL editor.
--
-- Dipakai oleh src/lib/alert-state.ts:
--   • terminal_alert_state  : state edge-trigger alert (regime M15, lock cron, AI terakhir)
--   • terminal_predictions  : log kesimpulan + evaluasi 2 jam kemudian (kalibrasi akurasi)
--   • terminal_setup_journal: jurnal setup sentuh zona (Entry/SL/TP + snapshot chart)
-- Ditulis dengan SUPABASE_SERVICE_ROLE_KEY (bypass RLS). RLS diaktifkan TANPA
-- policy untuk anon/authenticated, sehingga tabel tidak bisa dibaca/ditulis lewat
-- anon key dari browser.

create extension if not exists pgcrypto;

create table if not exists public.terminal_alert_state (
  id text primary key,
  state jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.terminal_predictions (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  dir text not null check (dir in ('BULLISH', 'BEARISH', 'NETRAL')),
  confidence int check (confidence between 0 and 100),
  price numeric not null check (price > 0),
  regime text,
  evaluated boolean not null default false,
  correct boolean,
  price_after numeric,
  evaluated_at timestamptz
);

-- Kolom yang mungkin belum ada bila tabel dibuat manual dari komentar lama.
alter table public.terminal_predictions add column if not exists evaluated_at timestamptz;

create index if not exists terminal_predictions_pending_idx
  on public.terminal_predictions (created_at) where evaluated = false;
create index if not exists terminal_predictions_created_idx
  on public.terminal_predictions (created_at desc);

alter table public.terminal_alert_state enable row level security;
alter table public.terminal_predictions enable row level security;

-- Cabut akses default dari role publik (service_role tetap bisa karena bypass RLS).
revoke all on public.terminal_alert_state from anon, authenticated;
revoke all on public.terminal_predictions from anon, authenticated;

-- Jurnal setup otomatis (halaman /terminal/jurnal): satu baris per notif sentuh zona,
-- dipantau sampai TP / SL. `data` = snapshot candle + rencana; `note` = catatan admin.
create table if not exists public.terminal_setup_journal (
  id text primary key,
  created_at timestamptz not null default now(),
  status text not null default 'running',
  settled boolean not null default false,
  data jsonb not null,
  note text,
  updated_at timestamptz not null default now()
);

create index if not exists terminal_setup_journal_open_idx
  on public.terminal_setup_journal (created_at) where settled = false;
create index if not exists terminal_setup_journal_created_idx
  on public.terminal_setup_journal (created_at desc);

alter table public.terminal_setup_journal enable row level security;
revoke all on public.terminal_setup_journal from anon, authenticated;
