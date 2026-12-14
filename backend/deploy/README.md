# 华为云 ECS 部署

Overview、病害地图、盘古助手和工单共用同一个 HTTPS 入口。应用复用现有 RDS PostgreSQL，用已有的专用应用账号读取档案和照片、读取和新增工单。部署包可以在 `ict` 仓库根目录生成。

```powershell
python backend/deploy/package.py
```

输出位于 `.tools/roadsense-deploy/roadsense-ecs.tar.gz`。现场照片和巡检档案由 RDS 提供。部署包只包含程序、界面素材和配置模板。

## 安装服务

使用 Ubuntu 24.04 ECS。同区域部署时，让 ECS 和 RDS 使用同一个 VPC，数据库安全组只允许应用所在安全组访问 PostgreSQL 端口。中国香港 ECS 连接北京四 RDS 时，使用 RDS 的公网读写地址，数据库安全组只新增该 ECS 的固定公网 IPv4（`/32`）到 PostgreSQL 端口的入方向规则，继续验证 RDS 证书。应用需要出站 HTTPS 调用 MaaS。FastAPI 的 8000 端口只在 ECS 内部监听。

将部署包和 RDS CA 证书通过 SSH 复制到服务器。以下命令在服务器上执行。

```bash
sudo apt update
sudo apt install python3-venv nginx apache2-utils ca-certificates
id roadsense >/dev/null 2>&1 || sudo useradd --system --user-group --home-dir /nonexistent --no-create-home --shell /usr/sbin/nologin roadsense
sudo install -d -m 0755 /opt/roadsense /etc/roadsense
sudo tar --no-same-owner -xzf roadsense-ecs.tar.gz -C /opt/roadsense
sudo python3 -m venv /opt/roadsense/.venv
sudo /opt/roadsense/.venv/bin/pip install -r /opt/roadsense/requirements-backend.txt
sudo install -m 0644 rds-ca.pem /etc/roadsense/rds-ca.pem
sudo install -m 0644 /opt/roadsense/backend/deploy/roadsense.service /etc/systemd/system/roadsense.service
```

首次部署时用 `sudo install -m 0600 /opt/roadsense/backend/deploy/backend.env.example /etc/roadsense/backend.env` 创建配置，再用 `sudoedit /etc/roadsense/backend.env` 填入 RDS 读写地址、已有的应用账号和密码、MaaS API Key。更新代码时保留服务器上的这份文件。保持证书校验开启。

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now roadsense
curl --fail --silent --output /dev/null http://127.0.0.1:8000/api/defects
```

## 接入团队 HTTPS 入口

在已获准使用的入口上配置 HTTPS 和团队认证。使用本实例的 Nginx 时，将模板中的证书和私钥路径改为服务器上证书的实际路径，将 `roadsense.example` 改成证书对应的域名或公网 IP。华为云中国大陆节点的公网网站需先完成备案或接入备案。 [华为云备案说明](https://support.huaweicloud.com/icp_faq/icp_05_0145.html)

使用中国香港 ECS 的公网 IP 做入口时，可以用 Certbot 5.4 或更高版本获取 Let's Encrypt IP 证书。IP 证书有效期约六天，需开启自动续期和续期后的 Nginx 重载。用 HTTP 验证证书时，80 端口只需提供 ACME 验证文件，项目页面和接口走 443。 [Let's Encrypt IP 证书说明](https://letsencrypt.org/2026/03/11/shorter-certs-certbot)

首次使用 `sudo htpasswd -B -c /etc/roadsense/team.htpasswd 队员账号` 创建密码文件，后续添加账号时省略 `-c`。Ubuntu 默认 Nginx 以 `www-data` 读取密码文件。

```bash
sudo chgrp www-data /etc/roadsense/team.htpasswd
sudo chmod 0640 /etc/roadsense/team.htpasswd
sudo install -m 0644 /opt/roadsense/backend/deploy/roadsense.nginx.conf /etc/nginx/sites-available/roadsense
sudoedit /etc/nginx/sites-available/roadsense
sudo ln -s /etc/nginx/sites-available/roadsense /etc/nginx/sites-enabled/roadsense
sudo nginx -t
sudo systemctl reload nginx
```

从队友的网络打开入口。未登录时，`/`、`/api/defects` 和图片接口都应要求登录。登录后，从 Overview 打开地图、病害详情和代表图。用一条通用问题验证盘古问答。在已有工单的病害中点击生成工单，确认返回原有草稿，刷新后仍能读取。新病害生成的工单会保存为待审核草稿，供所有登录队员查看。

## 视频上传与识别

云端作业页的「行程上传」接收同一行程的短视频和带时间戳的 GPX。填写视频第一帧的北京时间。当前 CPU 演示配置支持最长 30 秒、1080p、64 MiB 的视频和 4 MiB 的 GPX，每次处理一趟。手机视频统一到 15 FPS 后，使用 `bestm.pt` 检测并通过 ByteTrack 跟踪，再用 GPX 对齐定位。

有定位的观测先和 RDS 中已有的病害比对。系统在 15 米内结合类别、道路侧别、航向及代表图匹配。只有能唯一确认的旧病害才沿用原编号并新增观测。新病害或无法可靠匹配的结果单独建档。数据库事务提交后，有坐标的结果可在地图查看，缺少定位的结果保留在档案中。处理结束后清理原始上传文件。

再次提交内容完全相同的视频时，后台根据 RDS 中保存的 SHA-256 复用原病害编号和 GPS 结果。旧任务没有视频哈希时，只有整趟观测的时间、坐标、跟踪编号、类别和代表图完全一致才复用原结果。部署新版后台前先对已有数据库重跑 `backend/trip_ingest.sql`。

后台程序使用独立 Linux 用户和数据库账号。迁移管理员执行 `backend/trip_ingest.sql`，只授予处理账号读取、新增巡检记录和更新已有病害观测时间与次数的权限。配置 `/etc/roadsense/worker.env`，权限设为 `0600`。在独立虚拟环境安装 CPU 版 PyTorch、torchvision 和 `backend/deploy/requirements-worker.txt`，安装 FFmpeg。将项目的 `results/bestm.pt` 放在 `/etc/roadsense/models/bestm.pt`，并核对文件哈希。

Web 服务和后台须用 `ROADSENSE_TRIP_ROOT` 指向同一目录。首次部署时创建由 `roadsense` 组共用的 `2770` 目录，并用 `0660` 权限预建空的 `trips.sqlite`，让两个非 root 服务都能写入。Web 服务使用 `UMask=0007`，使后台可读取上传文件。升级时保留已有任务库。
