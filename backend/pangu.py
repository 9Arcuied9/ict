"""调用华为云 MaaS 预置模型 openPangu-2.0-Flash。"""
import argparse
import json
import os
from pathlib import Path
import sys
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


CONFIG_PATH = Path(__file__).resolve().parents[1] / '.env.pangu.json'
API_URL = 'https://api.modelarts-maas.com/v2/chat/completions'
MODEL_ID = 'openpangu-2.0-flash'
DEFAULT_QUESTION = '请用一句话说明道路坑槽和裂缝有什么区别。'


class PanguError(RuntimeError):
    """配置错误、调用失败或模型没有返回可用正文。"""


class PanguConfigurationError(PanguError):
    """尚未配置可用的 MaaS API Key。"""


def load_api_key() -> str:
    value = os.environ.get('MAAS_API_KEY') or read_local_api_key()
    if not isinstance(value, str) or not value.strip():
        raise PanguConfigurationError('请先开通 MaaS 预置模型，并在后端配置 MAAS_API_KEY。')
    key = value.strip()
    if not all(33 <= ord(char) <= 126 for char in key):
        raise PanguConfigurationError('请填写 MaaS API Key 本身，前面无需写 Bearer。')
    return key


def read_local_api_key() -> str | None:
    try:
        local = json.loads(CONFIG_PATH.read_text(encoding='utf-8-sig'))
    except FileNotFoundError:
        local = {}
    except (OSError, ValueError):
        raise PanguConfigurationError('无法读取 .env.pangu.json，请检查文件权限和 JSON 格式。') from None
    if not isinstance(local, dict):
        raise PanguConfigurationError('.env.pangu.json 应为 JSON 对象。')

    value = local.get('MAAS_API_KEY')
    return value if isinstance(value, str) else None


def chat(messages: list[dict[str, str]], *, max_tokens: int = 600, timeout: float = 30) -> str:
    api_key = load_api_key()
    request = Request(
        API_URL,
        data=json.dumps({
            'model': MODEL_ID,
            'messages': messages,
            'max_completion_tokens': max_tokens,
            'thinking': {'type': 'disabled'},
            'stream': False,
        }, ensure_ascii=False).encode('utf-8'),
        headers={'Content-Type': 'application/json', 'Accept': 'application/json'},
        method='POST',
    )
    # 将鉴权限制在原始请求，避免它随 HTTP 重定向发送到其他地址。
    request.add_unredirected_header('Authorization', 'Bearer ' + api_key)
    try:
        with urlopen(request, timeout=timeout) as response:
            result = json.load(response)
    except HTTPError as exc:
        exc.close()
        hint = {
            401: '请检查 API Key。',
            403: '请检查账号是否有权使用已开通的 MaaS 预置服务。',
            404: '请检查 openPangu-2.0-Flash 预置服务是否已开通。',
            429: '服务触发了限流或额度限制。',
        }.get(exc.code, '请查看控制台的模型服务状态。')
        raise PanguError(f'盘古服务返回 HTTP {exc.code}。{hint}') from None
    except URLError:
        raise PanguError('无法连接盘古服务，请检查网络和调用地址。') from None
    except TimeoutError:
        raise PanguError('盘古调用超时。') from None
    except OSError:
        raise PanguError('盘古连接中断，请稍后重试。') from None
    except ValueError:
        raise PanguError('盘古响应不是有效 JSON。') from None

    try:
        choice = result['choices'][0]
        answer = choice['message']['content']
    except (KeyError, IndexError, TypeError):
        raise PanguError('盘古响应缺少回答正文。') from None
    if choice.get('finish_reason') == 'length':
        raise PanguError('盘古回答超出长度限制，请重试。')
    if not isinstance(answer, str) or not answer.strip():
        raise PanguError('盘古返回了空回答。')
    return answer.strip()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('question', nargs='?', default=DEFAULT_QUESTION, help='发给盘古的测试问题')
    args = parser.parse_args()
    if not args.question.strip():
        parser.error('测试问题不能为空。')
    try:
        print(chat([{'role': 'user', 'content': args.question}]))
    except PanguError as exc:
        print(exc, file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
