-- Genuine public artwork from each exact Google Play listing, verified 2026-12-03.
-- All six images were downloaded without redirects and checked as square 512x512 PNG.
-- Change artwork only: never replace custom icons, import an APK, or grant device access.
with verified_artwork(package_name, source_url, icon_url) as (
  values
  ('app.kosherscan.kosher_scan', 'https://play.google.com/store/apps/details?id=app.kosherscan.kosher_scan', 'https://play-lh.googleusercontent.com/g3Q4lTPL3ssknaDCyJs1qGitAqON-PBuc5wg-lEpEnLtsE7pJBdREgbqDzJ3_ZmYgF_-B1nR1e9gJ5UprqLPJZw=s0-br30'),
  ('com.linkedin.android', 'https://play.google.com/store/apps/details?id=com.linkedin.android', 'https://play-lh.googleusercontent.com/oij55bxj3e-4JrhGntpki0lnQyE8yQn8X5FPEzZ0t7cLppeiSINynEk7n9COoh7QSaCOZ_yiPO31NVaW4SDbWg=s0-br30'),
  ('com.waze', 'https://play.google.com/store/apps/details?id=com.waze', 'https://play-lh.googleusercontent.com/d4dltd4baeDGnfJD1H-ut68ERsIynfywij9zHRL7ioB-PJW3ENw-bFgg08KGPo8zQfSyRW36e58xhlqQ0pE1gg=s0-br30'),
  ('com.whatsapp', 'https://play.google.com/store/apps/details?id=com.whatsapp', 'https://play-lh.googleusercontent.com/Gqxk4T0uZsDwFp07DE-508hkyvcNmgFuRwPiwTEfF7D7OzGv1FdHDzEyMxNsSBZLOJlGpe3ULvVM2RgrRAlBqA=s0-br30'),
  ('net.calj.android', 'https://play.google.com/store/apps/details?id=net.calj.android', 'https://play-lh.googleusercontent.com/z5QddjXa9NxgdNqWYnWPybS0a_IqcLhO6GoKbLUoXMQw5ovoFhiu93w5OhFMJveD8hsLpGqZYRwzKXXVIDEcasQ=s0-br30'),
  ('tfilon.tfilon', 'https://play.google.com/store/apps/details?id=tfilon.tfilon', 'https://play-lh.googleusercontent.com/dBCt749VvclmppLRtT-ICjB7mGEag8K7bZ3WQiVnBfIDpgjDjrbhgQ6bM0b9-8zLrk62BC58K4ipLvbpF-ByO0U=s0-br30')
)
update public.yd_catalog as catalog
set icon_url = verified_artwork.icon_url
from verified_artwork
where catalog.package_name = verified_artwork.package_name
  and catalog.source_url = verified_artwork.source_url
  and catalog.icon_url is null;
