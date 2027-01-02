#!/usr/bin/env bash
#   scripts/fix-video-time-zones.sh            # dry run: prints what it would change, then rolls back
#   scripts/fix-video-time-zones.sh --apply    # makes the change
set -euo pipefail

case "${1:-}" in
  "") ending=rollback ;;
  --apply) ending=commit ;;
  *)
    echo "Usage: $0 [--apply]" >&2
    exit 2
    ;;
esac

sudo docker exec -i immich_postgres psql -X -q -U postgres -d immich -v ON_ERROR_STOP=1 <<SQL
begin;

create temporary table video_zone on commit drop as
select
  video.id,
  video."ownerId",
  stored.value->>'timeZone' as "storedZone",
  photo."timeZone" as "photoZone",
  coalesce(stored.value->>'timeZone', photo."timeZone", 'Asia/Kolkata') as zone
from asset video
join asset_exif video_exif on video_exif."assetId" = video.id
left join asset_metadata stored on stored."assetId" = video.id and stored.key = 'memento-time-zone'
left join lateral (
  select photo_exif."timeZone"
  from asset photo
  join asset_exif photo_exif on photo_exif."assetId" = photo.id
  where photo."ownerId" = video."ownerId"
    and photo.type = 'IMAGE'
    and photo."deletedAt" is null
    and photo_exif."timeZone" is not null
    and photo_exif."timeZone" not in ('UTC', 'UTC+0')
    and photo_exif."dateTimeOriginal" between video_exif."dateTimeOriginal" - interval '24 hours'
      and video_exif."dateTimeOriginal" + interval '24 hours'
  order by abs(extract(epoch from photo_exif."dateTimeOriginal" - video_exif."dateTimeOriginal"))
  limit 1
) photo on true
where video.type = 'VIDEO'
  and video."deletedAt" is null
  and video.visibility <> 'hidden'
  and video_exif."timeZone" = 'UTC'
  and video_exif.latitude is null
  and not ('timeZone' = any(coalesce(video_exif."lockedProperties", '{}')))
  and lower(video."originalFileName") !~ '\.(avi|3gp)$'
  and video_exif."dateTimeOriginal" - video."fileModifiedAt" not between interval '5 hours' and interval '6 hours';

insert into asset_metadata ("assetId", key, value)
select id, 'memento-time-zone', jsonb_build_object('timeZone', zone) from video_zone
on conflict ("assetId", key) do nothing;

update asset_job_status set "metadataExtractedAt" = null
where "assetId" in (select id from video_zone);

\echo 'Videos per owner:'
select left("ownerId"::text, 8) as owner, count(*) as videos from video_zone group by 1 order by 1;

\echo 'Where the time zone came from:'
select
  case
    when "storedZone" is not null then 'already stored'
    when "photoZone" is not null then 'nearby photo'
    else 'Asia/Kolkata fallback'
  end as source,
  count(*) as videos
from video_zone group by 1 order by 1;

\echo 'Videos per time zone:'
select zone, count(*) as videos from video_zone group by zone order by videos desc, zone;

$ending;
SQL

if [ "$ending" = commit ]; then
  echo "Done. Now run Administration → Jobs → Extract metadata → Missing."
else
  echo "Dry run: nothing was changed. Run with --apply to make the change."
fi
