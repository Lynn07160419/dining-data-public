#!/usr/bin/env bash
set -euo pipefail

app_root="/var/www/info-hub"
data_dir="/var/lib/info-hub"
sync_code_file="$data_dir/sync-code"
unit_source="$app_root/deploy/info-hub.service"
unit_target="/etc/systemd/system/info-hub.service"

if [[ "${EUID}" -ne 0 ]]; then
  echo "请使用 root 用户运行这个安装程序。" >&2
  exit 1
fi

if ! id infohub >/dev/null 2>&1; then
  echo "服务器上不存在 infohub 服务用户。" >&2
  exit 1
fi

if [[ ! -f "$unit_source" ]]; then
  echo "没有找到后台服务配置文件。" >&2
  exit 1
fi

install -d -m 0700 -o infohub -g infohub "$data_dir"

if [[ -f "$sync_code_file" ]]; then
  chown infohub:infohub "$sync_code_file"
  chmod 0600 "$sync_code_file"
  echo "检测到原来的同步码；首次启动时会把旧笔记迁入对应转盘。"
else
  echo "未检测到旧同步码；可直接在网页中创建转盘。"
fi

chown -R infohub:infohub "$app_root"
install -m 0644 "$unit_source" "$unit_target"
systemctl daemon-reload
systemctl enable info-hub >/dev/null
systemctl restart info-hub

if systemctl is-active --quiet info-hub; then
  echo "info-hub 已启动，多转盘同步服务可用。"
else
  systemctl status info-hub --no-pager
  exit 1
fi
