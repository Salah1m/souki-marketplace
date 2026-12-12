-- Applied to Supabase as migration 20261212020817_add_optional_unique_profile_usernames.
-- Additive-only change: existing profile rows remain valid and existing UUID links keep working.
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS username text;

ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_username_format_check
  CHECK (
    username IS NULL OR (
      username = lower(username)
      AND username ~ '^[a-z0-9_]{3,24}$'
      AND username NOT IN (
        'admin','administrator','settings','account','seller','profile',
        'login','logout','signup','register','auth','api','assets',
        'messages','message','listing','listings','about','contact',
        'support','privacy','terms','favorites','followers','search',
        'categories','category','download','app','index','home'
      )
    )
  );

CREATE UNIQUE INDEX IF NOT EXISTS profiles_username_lower_unique
  ON public.profiles (lower(username))
  WHERE username IS NOT NULL;

-- Safe application rollback: revert the frontend files to the backup branch.
-- Keep this nullable column and index in place so any usernames already claimed are preserved.
