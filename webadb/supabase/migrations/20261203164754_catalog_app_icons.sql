-- Optional public app artwork; existing releases and every access rule remain unchanged.
alter table public.yd_catalog add column if not exists icon_url text;

do $$
begin
  if not exists(select 1 from pg_constraint
    where conrelid='public.yd_catalog'::regclass and conname='yd_catalog_icon_url') then
    alter table public.yd_catalog add constraint yd_catalog_icon_url check (
      icon_url is null or (
        length(icon_url) between 1 and 2048
        and (icon_url ~ '^https://(play-lh|lh3)\.googleusercontent\.com/[A-Za-z0-9_-]+(/[A-Za-z0-9_-]+)*(=[A-Za-z0-9_-]+)?$'
          or icon_url ~ '^https://yidreamkosher\.github\.io/YiDream-Suite/assets/app-icons/[a-z0-9][a-z0-9_-]{0,119}\.(png|webp|jpe?g)$')
      )
    );
  end if;
end;
$$;

comment on column public.yd_catalog.icon_url is
  'Optional app artwork from an exact Google Play image host. Not an APK URL or an application permission.';

-- yd_device_catalog returns setof yd_catalog, so old clients can ignore this nullable field.
notify pgrst, 'reload schema';
