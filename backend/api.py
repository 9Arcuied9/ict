from contextlib import asynccontextmanager
from datetime import datetime
from mimetypes import add_type
from os import environ
from pathlib import Path as FilePath
from typing import Annotated, Literal
from urllib.parse import urlencode

from fastapi import FastAPI, HTTPException, Path, Request, Response
from fastapi.encoders import jsonable_encoder
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
import psycopg
from pydantic import BaseModel

from web.coords import wgs84_to_gcj02

from .db import connect, connect as connect_direct, create_pool
from .maintenance import (
    AssistantQuestion, DefectAnswer, DefectQuestion, QUANTITY_NOTE, WorkOrder,
    answer_question, assistant_answer, propose_order, question_context,
)
from .pangu import MODEL_ID, PanguConfigurationError, PanguError
from .trip_upload import router as trip_router


@asynccontextmanager
async def lifespan(application: FastAPI):
    if environ.get('INSPECTION_DB_POOL') != '1':
        yield
        return

    with create_pool() as pool:
        application.state.database_pool = pool
        try:
            yield
        finally:
            application.state.database_pool = None


app = FastAPI(title='道路病害详情 API', version='1.0', lifespan=lifespan)
app.include_router(trip_router)
app.state.work_order_writes = True
DefectId = Annotated[int, Path(ge=1, le=2**63 - 1)]
WEB_ROOT = FilePath(__file__).resolve().parents[1] / 'web'
SNAPSHOT_ROOT = WEB_ROOT / 'local-preview'
add_type('text/javascript', '.js')
app.mount('/ui', StaticFiles(directory=WEB_ROOT / 'ui'), name='road-ui')
if SNAPSHOT_ROOT.is_dir():
    app.mount('/local-preview', StaticFiles(directory=SNAPSHOT_ROOT), name='snapshot-preview')


def connect():
    pool = getattr(app.state, 'database_pool', None)
    return pool.connection() if pool is not None else connect_direct()


def ui_page(request: Request, filename: str):
    path = '/' + filename
    requested_source = request.query_params.get('source')
    source = 'snapshot' if requested_source == 'snapshot' and SNAPSHOT_ROOT.is_dir() else 'database'
    if request.url.path != path or requested_source != source:
        params = [(key, value) for key, value in request.query_params.multi_items() if key != 'source']
        params.append(('source', source))
        return RedirectResponse(path + '?' + urlencode(params))
    return FileResponse(WEB_ROOT / filename, media_type='text/html')


@app.get('/', include_in_schema=False)
@app.get('/overview.html', include_in_schema=False)
def overview_page(request: Request):
    return ui_page(request, 'overview.html')


@app.get('/map/', include_in_schema=False)
@app.get('/map.html', include_in_schema=False)
def map_page(request: Request):
    return ui_page(request, 'map.html')


@app.get('/desk.html', include_in_schema=False)
def desk_page(request: Request):
    return ui_page(request, 'desk.html')


@app.get('/assistant.html', include_in_schema=False)
def assistant_page(request: Request):
    return ui_page(request, 'assistant.html')


@app.get('/config.js', include_in_schema=False)
@app.get('/map/config.js', include_in_schema=False)
def map_config():
    return FileResponse(WEB_ROOT / 'config.js', media_type='text/javascript')


class MapDefect(BaseModel):
    id: str
    type: str
    last_seen: datetime | None
    obs_count: int
    lng_gcj: float | None
    lat_gcj: float | None
    image_url: str | None


class Observation(BaseModel):
    trip_id: str
    event_id: str
    type: str
    captured_at: datetime | None
    lat: float | None
    lon: float | None
    peak_s: float | None
    gps_quality: str | None
    decision: str | None


class DefectDetail(BaseModel):
    defect_id: int
    type: str
    coordinate_system: Literal['WGS84'] = 'WGS84'
    lat: float | None
    lon: float | None
    first_seen: datetime | None
    last_seen: datetime | None
    observation_count: int
    heading: float | None
    road_side: str | None
    image_url: str | None
    observations: list[Observation]


@app.exception_handler(psycopg.OperationalError)
@app.exception_handler(psycopg.errors.UndefinedTable)
def database_unavailable(request, exc):
    return JSONResponse(status_code=503, content={'detail': '病害数据库暂不可用，请检查连接和导入状态'})


@app.exception_handler(PanguError)
def model_unavailable(request, exc):
    status = 503 if isinstance(exc, PanguConfigurationError) else 502
    return JSONResponse(status_code=status, content={'detail': str(exc)})


@app.get('/api/defects', response_model=list[MapDefect], summary='读取地图和病害列表')
def list_defects():
    with connect() as conn:
        rows = conn.execute("""
            SELECT d.defect_id::text AS id, d.damage_class AS type, d.last_seen,
                   d.observation_count AS obs_count, d.lon, d.lat,
                   CASE WHEN i.defect_id IS NOT NULL THEN '/api/defects/' || d.defect_id || '/image' END AS image_url
            FROM inspection.defects d
            LEFT JOIN inspection.images i ON i.defect_id = d.defect_id AND i.crop = d.crop
            ORDER BY d.defect_id
        """).fetchall()
    for row in rows:
        lng, lat = row.pop('lon'), row.pop('lat')
        row['lng_gcj'], row['lat_gcj'] = wgs84_to_gcj02(lng, lat) if lng is not None else (None, None)
    return rows


@app.get('/api/defects/{defect_id}', response_model=DefectDetail, summary='按病害编号查询档案和观测时间线')
def defect_detail(defect_id: DefectId):
    with connect() as conn:
        # 同一条查询中的档案和时间线来自同一数据库快照。
        row = conn.execute("""
            SELECT d.defect_id, d.damage_class AS type, d.lat, d.lon, d.first_seen, d.last_seen,
                   d.observation_count, d.heading, d.road_side,
                   CASE WHEN i.defect_id IS NOT NULL THEN '/api/defects/' || d.defect_id || '/image' END AS image_url,
                   COALESCE((
                       SELECT jsonb_agg(jsonb_build_object(
                           'trip_id', o.trip_id, 'event_id', o.event_id, 'type', o.damage_class,
                           'captured_at', o.captured_at, 'lat', o.lat, 'lon', o.lon,
                           'peak_s', o.peak_s, 'gps_quality', o.gps_quality, 'decision', o.decision
                       ) ORDER BY o.captured_at NULLS LAST, o.trip_id)
                       FROM inspection.observations o WHERE o.defect_id = d.defect_id
                   ), '[]'::jsonb) AS observations
            FROM inspection.defects d
            LEFT JOIN inspection.images i ON i.defect_id = d.defect_id AND i.crop = d.crop
            WHERE d.defect_id = %s
        """, (defect_id,)).fetchone()
    if row is None:
        raise HTTPException(404, '找不到该病害')
    return row


@app.get('/api/defects/{defect_id}/image', response_class=Response,
         responses={200: {'content': {'image/jpeg': {}}}}, summary='查看该处病害的代表图')
def defect_image(defect_id: DefectId):
    # PostgreSQL's text representation doubles the size of a JPEG bytea in transit.
    with connect() as conn, conn.cursor(binary=True) as cursor:
        row = cursor.execute("""
            SELECT i.jpeg FROM inspection.images i
            JOIN inspection.defects d ON d.defect_id = i.defect_id AND d.crop = i.crop
            WHERE i.defect_id = %s
        """, (defect_id,)).fetchone()
    if row is None:
        raise HTTPException(404, '该病害没有已入库的代表图')
    return Response(row['jpeg'], media_type='image/jpeg')


def read_work_order(conn, defect_id: int):
    row = conn.execute("""
        SELECT d.defect_id, w.recommendation, w.priority, w.rationale, w.quantity_note,
               w.status, w.model, w.created_at
        FROM inspection.defects d
        LEFT JOIN inspection.work_orders w ON w.defect_id = d.defect_id
        WHERE d.defect_id = %s
    """, (defect_id,)).fetchone()
    if row is None:
        raise HTTPException(404, '找不到该病害')
    return row if row['created_at'] is not None else None


def get_work_order(defect_id: int):
    with connect() as conn:
        return read_work_order(conn, defect_id)


@app.get('/api/defects/{defect_id}/work-order', response_model=WorkOrder | None, summary='查询待审核养护工单')
def inspect_work_order(defect_id: DefectId, response: Response):
    response.headers['X-Work-Order-Writes'] = 'enabled' if app.state.work_order_writes else 'disabled'
    return get_work_order(defect_id)


@app.post('/api/defects/{defect_id}/work-order', response_model=WorkOrder, summary='生成并保存待审核养护工单')
def generate_work_order(defect_id: DefectId):
    if not app.state.work_order_writes:
        raise HTTPException(405, '当前库以只读模式连接，可查看已有工单。')
    existing = get_work_order(defect_id)
    if existing is not None:
        return existing

    detail = jsonable_encoder(defect_detail(defect_id))
    advice = propose_order(detail)
    with connect() as conn:
        conn.execute("""
            INSERT INTO inspection.work_orders
                (defect_id, recommendation, priority, rationale, quantity_note, model)
            VALUES (%s, %s, %s, %s, %s, %s)
            ON CONFLICT (defect_id) DO NOTHING
        """, (defect_id, advice.recommendation, advice.priority, advice.rationale, QUANTITY_NOTE, MODEL_ID))
        return read_work_order(conn, defect_id)


@app.post('/api/defects/{defect_id}/ask', response_model=DefectAnswer, summary='问当前病害或常见养护问题')
def ask_defect(defect_id: DefectId, body: DefectQuestion):
    detail = jsonable_encoder(defect_detail(defect_id))
    order = get_work_order(defect_id)
    return DefectAnswer(answer=answer_question(detail, body.question, order), model=MODEL_ID)


@app.post('/api/assistant/chat', response_model=DefectAnswer, summary='与路医生盘古助手对话')
def ask_assistant(body: AssistantQuestion):
    context = None
    if body.defect_id is not None:
        detail = jsonable_encoder(defect_detail(body.defect_id))
        context = question_context(detail, get_work_order(body.defect_id))
    return DefectAnswer(answer=assistant_answer(body, context), model=MODEL_ID)
