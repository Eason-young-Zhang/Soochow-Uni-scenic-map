#!/usr/bin/env bash
# 防止 Mac 睡眠（试用期间建议开着；Ctrl+C 停止）
echo "caffeinate 已启动：保持系统/磁盘/网络唤醒；关闭请 Ctrl+C"
exec caffeinate -dimsu
