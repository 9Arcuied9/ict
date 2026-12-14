"""Receive a video and GPX pair for background processing."""

from datetime import datetime
from os import environ
from pathlib import PurePosixPath

from fastapi import APIRouter, HTTPException, Request
from starlette.datastructures import UploadFile

from .trip_queue import FORMATS, MAX_SECONDS, TRACK_BYTES, VIDEO_BYTES, QueueFull, TripQueue


router = APIRouter(prefix='/api/trips', tags=['巡检行程'])


def configured_queue():
    if not (root := environ.get('ROADSENSE_TRIP_ROOT')):
        raise HTTPException(503, '当前后端未开启视频处理。')
    return TripQueue(root)


async def save_file(upload, path, limit):
    written = 0
    with path.open('xb') as output:
        while block := await upload.read(1024 * 1024):
            written += len(block)
            if written > limit:
                raise HTTPException(413, '视频或轨迹超出上传大小限制。')
            output.write(block)
    if not written:
        raise HTTPException(422, '视频和 GPX 轨迹均不能为空。')


@router.get('')
def list_trips():
    return {
        'jobs': configured_queue().list(), 'video_bytes': VIDEO_BYTES,
        'track_bytes': TRACK_BYTES, 'max_seconds': MAX_SECONDS,
    }


@router.post('', status_code=202)
async def submit_trip(request: Request):
    queue = configured_queue()
    size = request.headers.get('content-length', '')
    if not size.isdecimal():
        raise HTTPException(411, '上传需要提供文件长度。')
    if len(size) > 9 or int(size) > VIDEO_BYTES + TRACK_BYTES + 65536:
        raise HTTPException(413, '视频或轨迹超出上传大小限制。')
    if not request.headers.get('content-type', '').lower().startswith('multipart/form-data'):
        raise HTTPException(422, '请同时提交视频和 GPX 轨迹。')
    async with request.form(max_files=2, max_fields=1, max_part_size=1024) as form:
        video, track, start = form.get('video'), form.get('track'), form.get('start', '')
        if not isinstance(video, UploadFile) or not isinstance(track, UploadFile):
            raise HTTPException(422, '请同时选择视频和 GPX 轨迹。')
        name = PurePosixPath((video.filename or '').replace('\\', '/')).name
        ext = PurePosixPath(name).suffix.lower()
        if ext not in FORMATS or not (track.filename or '').lower().endswith('.gpx'):
            raise HTTPException(422, '请上传受支持的视频格式和 GPX 文件。')
        if not isinstance(start, str):
            raise HTTPException(422, '视频开录时间格式无效。')
        start = start.strip()
        if start:
            try:
                timestamp = datetime.fromisoformat(start)
                if timestamp.utcoffset() is None:
                    raise ValueError
            except ValueError:
                raise HTTPException(422, '视频开录时间需要带时区。') from None
        try:
            job = queue.reserve(name[:200], ext, start or None)
        except QueueFull:
            raise HTTPException(429, '处理队列已满，请等已有任务结束后再上传。') from None
        video_path, track_path = queue.inputs(job)
        try:
            await save_file(video, video_path, VIDEO_BYTES)
            await save_file(track, track_path, TRACK_BYTES)
            queue.set_status(job, 'queued')
        except BaseException:
            queue.forget_upload(job)
            raise
    return {'id': job, 'status': 'queued'}
