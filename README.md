# 路医生 RoadSense

道路巡检、病害识别与养护辅助项目。仓库保留训练、巡检处理、数据导入和前端工作台所需的代码与模型。

## 仓库结构

| 路径 | 用途 |
| --- | --- |
| `backend/` | FastAPI 服务、PostgreSQL 访问、工单与盘古助手接口 |
| `web/` | 巡检总览、地图、工作台和本地预览页面 |
| `web/ui/` | 页面共用脚本、样式、图标和示例图片 |
| `scripts/` | 视频与轨迹处理、病害匹配、档案导入和环境检查 |
| `training/` | 训练数据准备逻辑 |
| `configs/` | 模型训练参数 |
| `results/` | 当前巡检模型和训练产出的模型权重 |
| `tests/` | 训练与后端的自动化测试 |
| `.vscode/` | 推荐扩展、编辑器设置和本地预览配置 |
| `.security/` | 仓库安全扫描配置 |

## 常用入口

- 本地巡检处理使用 `run_inspection.py`。运行前按当前巡检修改文件中的视频、GPX 和权重路径。
- 本地网页和接口的启动方式见 [`backend/README.md`](backend/README.md)。需要巡检 CSV 与 `crops/` 图片目录。
- Python 环境准备见 [`LOCAL_ENVIRONMENT.md`](LOCAL_ENVIRONMENT.md)。
- 云端模型训练和打包见 [`MODELARTS.md`](MODELARTS.md)。
- 当前巡检默认使用 `results/bestm.pt`。训练产物里的 `best.pt` 是训练流程的标准输出文件名。

## 本机数据

`.venv/`、`.tools/`、`output/` 和 `.env` 等机器相关文件由 `.gitignore` 排除。巡检数据、数据库凭据和 MaaS API Key 不应提交到 Git。
