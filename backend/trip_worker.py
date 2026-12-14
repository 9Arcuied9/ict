"""Run the existing detector on a queued clip and merge confirmed observations into RDS."""

from datetime import datetime, timedelta
from fractions import Fraction
from hashlib import file_digest
import json
import math
from os import environ
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
from time import sleep
from xml.etree.ElementTree import ParseError

from defusedxml.ElementTree import parse
from defusedxml.common import DefusedXmlException
from filelock import FileLock

from scripts.trip_observations import load_observations, read_video_gps

from .db import connect
from .trip_queue import FORMATS, MAX_SECONDS, TripQueue


JOB_TIMEOUT_SECONDS = 12 * 60


class InvalidTrip(ValueError):
    pass


def prepare_video(source, output, demuxer):
    input_args = ['-protocol_whitelist', 'file,pipe', '-f', demuxer, '-i', str(source)]
    try:
        probe = subprocess.run([
            'ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries',
            'stream=width,height,avg_frame_rate,duration:format=duration', '-of', 'json',
            *input_args,
        ], capture_output=True, check=True, timeout=25)
        metadata = json.loads(probe.stdout)
        stream = metadata['streams'][0]
        width, height = stream['width'], stream['height']
        duration = float(stream.get('duration') or metadata['format']['duration'])
        fps = Fraction(stream['avg_frame_rate'])
    except (ValueError, KeyError, IndexError, ZeroDivisionError, subprocess.SubprocessError):
        raise InvalidTrip('无法读取视频，请导出为常规 MP4 视频后重试。') from None
    if not math.isfinite(duration) or not 0 < duration <= MAX_SECONDS + 0.1:
        raise InvalidTrip(f'当前支持 {MAX_SECONDS} 秒以内的巡检片段。')
    if min(width, height) < 16 or max(width, height) > 1920 or min(width, height) > 1080 or not 0 < fps <= 120:
        raise InvalidTrip('请上传 1080p 或更低分辨率的视频。')
    try:
        subprocess.run([
            'ffmpeg', '-nostdin', '-loglevel', 'error', '-xerror', '-threads', '1', *input_args,
            '-map', '0:v:0', '-an', '-sn', '-dn', '-filter_threads', '1', '-t', str(MAX_SECONDS),
            '-vf', "fps=15,scale='min(1280,iw)':'min(1280,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",
            '-c:v', 'mpeg4', '-q:v', '4', '-threads', '1', str(output),
        ], capture_output=True, check=True, timeout=120)
    except subprocess.SubprocessError:
        raise InvalidTrip('视频无法完整解码，请重新导出为 MP4 后上传。') from None
    return duration


def read_track(track, name, start):
    try:
        if parse(track, forbid_dtd=True).getroot().tag.rsplit('}', 1)[-1] != 'gpx':
            raise ValueError
        fixes, started, _ = read_video_gps(track, Path(name), start)
    except (ParseError, DefusedXmlException, ValueError, KeyError, OverflowError):
        raise InvalidTrip('请使用带时间戳的 GPX 轨迹，并填写正确的北京时间开录时间。') from None
    if not fixes:
        raise InvalidTrip('GPX 没有带时间戳的有效轨迹点。')
    return fixes, started


def read_prior(conn, work, observations):
    from scripts.damage_matching import distance_m

    located = [row for row in observations if row['lat'] is not None]
    if not located:
        return {}
    prior = {}
    rows = conn.execute("""
        SELECT defect_id, damage_class AS class, lat, lon, heading, road_side
        FROM inspection.defects WHERE lat IS NOT NULL
    """).fetchall()
    with conn.cursor(binary=True) as cursor:
        for row in rows:
            near = [obs for obs in located if distance_m(obs['lat'], obs['lon'], row['lat'], row['lon']) <= 15]
            if not near:
                continue
            defect_id = row['defect_id']
            row['crop'] = None
            prior[defect_id] = row
            if not any(obs['class'] == row['class'] for obs in near):
                continue
            photo = cursor.execute("""
                SELECT i.jpeg FROM inspection.images i JOIN inspection.defects d
                    ON d.defect_id=i.defect_id AND d.crop=i.crop WHERE i.defect_id=%s
            """, (defect_id,)).fetchone()
            if photo:
                path = work / f'prior-{defect_id}.jpg'
                path.write_bytes(photo['jpeg'])
                row['crop'] = path
    return prior


def stored_trip(conn, trip_id):
    return conn.execute('SELECT defect_ids, duplicate_of FROM inspection.processed_trips WHERE trip_id=%s',
                        (trip_id,)).fetchone()


def record_trip(conn, trip_id, ids, video_sha256=None, duplicate_of=None):
    return conn.execute("""
        INSERT INTO inspection.processed_trips (trip_id, defect_ids, video_sha256, duplicate_of)
        VALUES (%s, %s, %s, %s) RETURNING defect_ids, duplicate_of
    """, (trip_id, ids, video_sha256, duplicate_of)).fetchone()


def reuse_video(conn, trip_id, video_sha256):
    row = conn.execute("""
        SELECT coalesce(duplicate_of, trip_id) AS original_trip, defect_ids
        FROM inspection.processed_trips WHERE video_sha256=%s
    """, (video_sha256,)).fetchone()
    if row is None:
        return None
    return record_trip(conn, trip_id, row['defect_ids'], duplicate_of=row['original_trip'])


def find_legacy_replay(conn, observations):
    """Require an exact copy of every observation before reusing a trip that predates video hashes."""
    if not observations or any(not obs['crop'] or not obs['captured_at'] for obs in observations):
        return None
    fields = ('class', 'captured_at', 'lat', 'lon', 'peak_s')
    expected = {}
    for obs in observations:
        with Path(obs['crop']).open('rb') as image:
            digest = file_digest(image, 'sha256').digest()
        shape = dict(obs, captured_at=datetime.fromisoformat(obs['captured_at']), image_hash=digest)
        expected[obs['event_id']] = tuple(shape[key] for key in (*fields, 'image_hash'))

    first = observations[0]
    rows = conn.execute("""
        SELECT p.trip_id, p.defect_ids, o.event_id, o.damage_class AS class, o.captured_at,
               o.lat, o.lon, o.peak_s, sha256(i.jpeg) AS image_hash
        FROM inspection.processed_trips p
        JOIN inspection.observations o ON o.trip_id=p.trip_id
        LEFT JOIN inspection.images i ON i.defect_id=o.defect_id
        WHERE p.duplicate_of IS NULL AND p.trip_id IN (
            SELECT trip_id FROM inspection.observations
            WHERE event_id=%(event_id)s AND damage_class=%(class)s
              AND captured_at=%(captured_at)s AND peak_s=%(peak_s)s
        )
        ORDER BY p.completed_at, p.trip_id
    """, first)
    candidates = {}
    for row in rows:
        ids, events = candidates.setdefault(row['trip_id'], (row['defect_ids'], {}))
        events[row['event_id']] = tuple(row[key] for key in (*fields, 'image_hash'))
    return next(((trip, ids) for trip, (ids, events) in candidates.items() if events == expected), None)


def lock_ingestion(conn):
    conn.execute("SET LOCAL statement_timeout = '100s'")
    # Video receipts and the legacy CSV importer share the lock used when writing archive IDs.
    conn.execute('SELECT pg_advisory_xact_lock(782431, 1)')


def ingest(trip_id, work, observations, video_sha256):
    from scripts.process_trip import _match_trip

    with connect() as conn:
        lock_ingestion(conn)
        stored = stored_trip(conn, trip_id) or reuse_video(conn, trip_id, video_sha256)
        if stored is not None:
            return stored
        replay = find_legacy_replay(conn, observations)
        if replay is not None:
            original_trip, ids = replay
            return record_trip(conn, trip_id, ids, video_sha256, original_trip)
        prior = read_prior(conn, work, observations)
        candidates = _match_trip(observations, prior, work)
        next_id = conn.execute('SELECT coalesce(max(defect_id),0) + 1 AS id FROM inspection.defects').fetchone()['id']
        affected = []
        for obs, defect_id, decision in candidates:
            obs = dict(obs, trip_id=trip_id, decision=decision)
            if defect_id is None:
                defect_id = next_id
                next_id += 1
                crop = f'crops/{defect_id}.jpg' if obs['crop'] else None
                obs.update(defect_id=defect_id, crop_path=crop)
                conn.execute("""
                    INSERT INTO inspection.defects
                        (defect_id, damage_class, lat, lon, first_seen, last_seen, observation_count,
                         heading, road_side, crop)
                    VALUES (%(defect_id)s, %(class)s, %(lat)s, %(lon)s, %(captured_at)s, %(captured_at)s,
                            1, %(heading)s, %(road_side)s, %(crop_path)s)
                """, obs)
                if crop:
                    jpeg = Path(obs['crop']).read_bytes()
                    conn.execute('INSERT INTO inspection.images (defect_id,crop,jpeg) VALUES (%s,%s,%b)',
                                 (defect_id, crop, jpeg))
            else:
                obs['defect_id'] = defect_id
                conn.execute("""
                    UPDATE inspection.defects SET observation_count=observation_count + 1,
                        first_seen=least(first_seen,%(captured_at)s),
                        last_seen=greatest(last_seen,%(captured_at)s)
                    WHERE defect_id=%(defect_id)s
                """, obs)
            conn.execute("""
                INSERT INTO inspection.observations
                    (defect_id,trip_id,event_id,damage_class,captured_at,lat,lon,peak_s,gps_quality,decision)
                VALUES (%(defect_id)s,%(trip_id)s,%(event_id)s,%(class)s,%(captured_at)s,
                        %(lat)s,%(lon)s,%(peak_s)s,%(gps_quality)s,%(decision)s)
            """, obs)
            affected.append(defect_id)
        return record_trip(conn, trip_id, sorted(set(affected)), video_sha256)


def process(queue, job, weights):
    trip_id = 'upload-' + job['id']
    video, track = queue.inputs(job['id'])
    with connect() as conn:
        stored = stored_trip(conn, trip_id)
        if stored is not None:
            return stored
        with video.open('rb') as upload:
            video_sha256 = file_digest(upload, 'sha256').digest()
        lock_ingestion(conn)
        stored = stored_trip(conn, trip_id) or reuse_video(conn, trip_id, video_sha256)
        if stored is not None:
            return stored
    fixes, started = read_track(track, job['name'], job['video_start'])
    with TemporaryDirectory(prefix='roadsense-clip-') as temp:
        work = Path(temp)
        normalized = work / 'input.mp4'
        duration = prepare_video(video, normalized, FORMATS[job['ext']])
        if fixes[-1].time < started or fixes[0].time > started + timedelta(seconds=duration):
            raise InvalidTrip('视频时段与 GPX 轨迹没有重叠，请校对开录时间和轨迹文件。')
        from scripts.track_video import run

        run(normalized, weights, work, 'cpu')
        observations = load_observations(work / 'events.csv', trip_id, started, gps_fixes=fixes,
                                         max_gap_s=5.0, max_accuracy_m=25.0)
        return ingest(trip_id, work, observations, video_sha256)


def complete_job(queue, job_id, receipt):
    ids = receipt['defect_ids']
    if receipt['duplicate_of'] is not None:
        message = '此视频已处理，已复用原结果。'
    elif ids:
        message = '跨行程比对完成，已更新病害档案。'
    else:
        message = '处理完成，未发现满足确认条件的病害。'
    queue.set_status(job_id, 'completed', message, ids)


def run_claimed_job(queue, job_id, weights):
    with queue.database() as db:
        job = db.execute("SELECT * FROM jobs WHERE id=? AND status='processing'", (job_id,)).fetchone()
    if job is None:
        raise RuntimeError('Missing claimed inspection job')
    try:
        receipt = process(queue, dict(job), weights)
    except InvalidTrip as exc:
        queue.set_status(job_id, 'failed', str(exc))
    except Exception as exc:
        print(f'Inspection job {job_id} failed: {type(exc).__name__}', flush=True)
        return 1
    else:
        complete_job(queue, job_id, receipt)
    return 0


def work(queue):
    with FileLock(str(queue.root / 'worker.lock'), timeout=0):
        queue.recover()
        while True:
            job = queue.claim()
            if job is None:
                sleep(3)
                continue
            job_id = job['id']
            try:
                result = subprocess.run(
                    [sys.executable, '-m', 'backend.trip_worker', job_id], timeout=JOB_TIMEOUT_SECONDS,
                )
                failure = None if result.returncode == 0 else '识别或入库失败，请稍后重新提交。'
            except subprocess.TimeoutExpired:
                failure = '视频处理超时，请截取更短的片段后重新上传。'
            if failure:
                # The child can stop after committing the trip but before updating the queue.
                with connect() as conn:
                    receipt = stored_trip(conn, 'upload-' + job_id)
                if receipt is None:
                    queue.set_status(job_id, 'failed', failure)
                else:
                    complete_job(queue, job_id, receipt)
            queue.remove_media(job_id)


def main():
    queue = TripQueue(environ['ROADSENSE_TRIP_ROOT'])
    weights = Path(environ['ROADSENSE_TRIP_WEIGHTS'])
    if not weights.is_file():
        raise RuntimeError('Missing configured inspection model weights')
    if len(sys.argv) == 2:
        return run_claimed_job(queue, sys.argv[1], weights)
    work(queue)
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
