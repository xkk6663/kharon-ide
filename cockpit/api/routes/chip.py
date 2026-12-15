"""cockpit.api.routes.chip —— 芯片接入（解析 / 一键接入 / 任务进度）。

三个端点，与 CLI 同源（都调 ``elab.platform.resolve`` / ``elab.platform.onboard``，
路由里不写业务逻辑）：

    GET  /api/chip/resolve?model=&limit=    只读：料号 → board 候选（同步，秒级）
    POST /api/chip/onboard                  202 + job：建工程 + 拉环境 + 构建 + 断言
    GET  /api/chip/job?job=                 任务快照（前端 500ms 轮询）

★ 为什么 onboard 必须异步：它可能含 ``west update`` / ``west sdk install`` / 整树
  编译，同步塞进一条 HTTP 请求里，前端 20s 默认超时就先死了。与 ``/api/pkg/*``
  同一套 202 + 轮询范式（``PkgJobManager``）。
"""

from __future__ import annotations

from cockpit.core import *  # noqa: F401,F403


def handle_get(h, path, qs):
    if path == "/api/chip/resolve":
        from elab.platform import resolve as resolve_mod

        model = (qs.get("model") or [""])[0]
        limit = (qs.get("limit") or ["8"])[0]
        try:
            limit_i = max(1, min(50, int(limit)))
        except ValueError:
            limit_i = 8
        return h._json(resolve_mod.resolve(h.cfg, model, limit=limit_i))
    if path == "/api/chip/job":
        job_id = (qs.get("job") or [""])[0]
        snap = h.onboard_jobs.snapshot(job_id)
        if snap is None:
            return h._err(404, "没有这个接入任务（或已结束很久）")
        return h._json(snap)
    return False


def handle_post(h, u, qs):
    if u.path != "/api/chip/onboard":
        return False
    from elab.platform import onboard as onboard_mod

    body = h._body()
    if not isinstance(body, dict):
        return h._err(400, "请求体必须是 JSON 对象")
    model = str(body.get("model") or body.get("chip") or "").strip()
    if not model:
        return h._err(400, "缺少 model（芯片型号，如 STM32F401RET6）")
    if h.onboard_jobs.busy():
        return h._err(409, "已有接入任务在跑 —— 等它完成")
    name = str(body.get("name") or "").strip()
    board = str(body.get("board") or "").strip()
    install_tools = body.get("install_tools") is not False
    do_build = body.get("build") is not False
    force = body.get("force") is True

    def work(log, stage):
        return onboard_mod.onboard(
            type(h).cfg, model, name=name, board=board,
            install_tools=install_tools, build=do_build, force=force,
            log=log, stage=stage)

    return h._json(h.onboard_jobs.start("onboard", model, work), 202)
