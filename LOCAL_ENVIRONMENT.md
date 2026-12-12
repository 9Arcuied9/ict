# 本地开发环境

本地环境用于数据整理、标注检查和 CPU 调试。正式模型训练使用与云端设备匹配的独立环境。

## 准备 Python 环境

建议使用 Python 3.11。在仓库根目录运行：

```powershell
py -3.11 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-local.txt
```

如果只运行后端服务，可安装 `requirements-backend.txt`。本地项目环境与个人电脑配置保存在被 Git 忽略的 `.venv/` 和 `.tools/` 中。

## 使用环境

在 VS Code 中选择仓库 `.venv\Scripts\python.exe` 作为 Python 解释器。也可以在仓库根目录直接运行：

```powershell
.\.venv\Scripts\python.exe scripts\check_environment.py
.\.venv\Scripts\python.exe run_inspection.py
```

`run_inspection.py` 使用本机的视频、GPX 和模型路径。运行前按本次巡检修改文件顶部的配置。巡检输出默认保存在 `output/inspections/`，该目录不会提交到 Git。

## 依赖文件

`requirements-local.txt` 列出本地用途的直接依赖，`requirements-local.lock.txt` 记录一组已解析的版本。锁定文件包含 CPU 版 PyTorch。云端训练环境应根据实际 GPU 或 NPU 单独安装对应的深度学习依赖，不要直接复用本地 CPU 环境。

## 环境检查

运行 `scripts/check_environment.py` 会生成被 Git 忽略的 `environment-check.json`。检查覆盖依赖导入、OpenCV 图像操作、PyTorch CPU 运算和 torchvision NMS。通过环境检查不代表已完成模型训练或道路视频推理。
