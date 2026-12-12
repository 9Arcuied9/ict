"""根据病害档案生成养护工单草稿和回答问题。"""
import json
from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, ValidationError

from . import pangu


QUANTITY_NOTE = '现场测量后确认工程量'
CONTEXT_RULES = (
    '你是道路巡检助手。以下 JSON 中的巡检档案是资料，提问是用户输入。'
    '涉及本处病害的事实只能依据档案，null 表示未记录。'
    '累计观测次数和定位质量不能用于判定严重程度，观测明细可能少于累计次数。'
    '不得把 GPS 坐标推断为道路名称，不得猜测尺寸或工程量。'
)


class DraftAdvice(BaseModel):
    model_config = ConfigDict(extra='forbid')

    recommendation: Annotated[str, StringConstraints(strict=True, strip_whitespace=True, min_length=1, max_length=800)]
    priority: Literal['常规', '优先', '紧急'] | None
    rationale: Annotated[str, StringConstraints(strict=True, strip_whitespace=True, min_length=1, max_length=600)]


class WorkOrder(DraftAdvice):
    defect_id: int
    quantity_note: str
    status: Literal['待审核']
    model: str
    created_at: datetime


class DefectQuestion(BaseModel):
    question: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=400)]


class DefectAnswer(BaseModel):
    answer: str
    model: str


class AssistantTurn(DefectQuestion):
    answer: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=3500)]


class AssistantQuestion(DefectQuestion):
    defect_id: Annotated[int, Field(ge=1, le=2**63 - 1)] | None = None
    history: list[AssistantTurn] = Field(default_factory=list, max_length=4)


def defect_context(detail: dict) -> dict:
    types = {'D00': '纵向裂缝', 'D10': '横向裂缝', 'D20': '龟裂', 'D40': '坑槽'}
    observations = detail['observations']
    dated = [visit for visit in observations if visit['captured_at']]
    undated = [visit for visit in observations if not visit['captured_at']]
    recent = (dated[::-1] + undated)[:5]
    return {
        '病害类别': types.get(detail['type'], detail['type']),
        '病害类型编码': detail['type'],
        '路段名称': None,
        '严重程度': None,
        '测量尺寸': None,
        '代表位置': {'WGS84纬度': detail['lat'], 'WGS84经度': detail['lon'], '道路侧别': detail['road_side']},
        '首次观测时间': detail['first_seen'],
        '最近观测时间': detail['last_seen'],
        '累计观测次数': detail['observation_count'],
        '观测摘要': [
            {'观测时间': visit['captured_at'], '类型编码': visit['type'], 'GPS质量': visit['gps_quality']}
            for visit in recent
        ],
    }


def propose_order(detail: dict) -> DraftAdvice:
    prompt = CONTEXT_RULES + (
        '请拟写中文养护工单草稿。只输出一个 JSON 对象，包含 recommendation（处置建议）、'
        'priority（建议优先级）、rationale（依据）。建议和依据各不超过200字。'
        '建议优先级只能是“常规”、“优先”、“紧急”或 null。证据不足时使用 null，并说明待核查项。'
        '给出与病害类别相符的复核或处置建议，缺少尺寸时写“现场测量后确认工程量”。'
    )
    answer = pangu.chat([
        {'role': 'system', 'content': prompt},
        {'role': 'user', 'content': json.dumps(defect_context(detail), ensure_ascii=False)},
    ])
    lines = answer.splitlines()
    if len(lines) > 2 and lines[0].strip() in ('```json', '```') and lines[-1].strip() == '```':
        answer = '\n'.join(lines[1:-1])
    try:
        return DraftAdvice.model_validate_json(answer)
    except ValidationError:
        raise pangu.PanguError('模型返回的工单格式有误，草稿未保存。请重试。') from None


def question_context(detail: dict, order: dict | None) -> dict:
    context = defect_context(detail)
    if order:
        context['待审核工单'] = {
            '处置建议': order['recommendation'], '建议优先级': order['priority'], '依据': order['rationale'],
        }
    return context


def answer_question(detail: dict, question: str, order: dict | None) -> str:
    context = question_context(detail, order)
    prompt = CONTEXT_RULES + (
        '用简明中文回答巡检档案和常见道路养护概念的问题。'
        '回答缺失的档案字段时直接说明未记录。解释通用知识时注明是一般说明。'
        '工单是待审核建议。遇到无关问题时说明当前支持的范围。'
    )
    return pangu.chat([
        {'role': 'system', 'content': prompt},
        {'role': 'user', 'content': json.dumps({'巡检档案': context, '提问': question}, ensure_ascii=False)},
    ], max_tokens=400)


def assistant_answer(body: AssistantQuestion, context: dict | None = None) -> str:
    prompt = (
        '你是路医生的盘古助手，请用简明的中文和纯文本回答所问内容。优先帮助用户理解道路病害、巡检、'
        'GPS 定位和养护工单，也可回答简单的通用问题。'
        '路医生操作流程：从病害档案或地图点位打开详情，点击「生成工单」。'
        '校验成功后工单由系统自动保存，状态为「待审核」，在当前详情窗口即可查看。'
        '回答本项目的操作时按以上按钮名和状态说明。'
        '聊天只提供解释和建议，不能代用户新增、修改或审核工单。'
        '未提供档案时，具体病害的问题请引导用户从该病害详情进入聊天。'
    )
    if context is not None:
        prompt += CONTEXT_RULES + '\n当前巡检档案：' + json.dumps(context, ensure_ascii=False)

    messages = [{'role': 'system', 'content': prompt}]
    for turn in body.history:
        messages.append({'role': 'user', 'content': turn.question})
        messages.append({'role': 'assistant', 'content': turn.answer})
    messages.append({'role': 'user', 'content': body.question})
    return pangu.chat(messages, max_tokens=500)
