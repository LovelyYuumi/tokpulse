#!/usr/bin/env python3
"""TokPulse persistent warm collector daemon.

Keeps usage.30s.py loaded in memory and serves line-delimited JSON-RPC calls
over stdin/stdout so refreshes avoid repeated Python cold-start overhead.
"""

from __future__ import annotations

import importlib.util
import io
import json
import os
import sys
import time
import traceback
from pathlib import Path

# Keep signed .app bundles intact by never writing __pycache__ next to collector scripts.
sys.dont_write_bytecode = True

_SCRIPT_PATH = Path(__file__).resolve().with_name("usage.30s.py")
_PROTO_IN = sys.stdin
_PROTO_OUT = sys.stdout
_MODULE = None


def _configure_stdio() -> None:
    for stream in (_PROTO_IN, _PROTO_OUT, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")


def _load_collector(force_reload: bool = False):
    global _MODULE
    if _MODULE is not None and not force_reload:
        return _MODULE
    spec = importlib.util.spec_from_file_location("tokpulse_collector", str(_SCRIPT_PATH))
    if spec is None or spec.loader is None:
        raise RuntimeError(f"Unable to load collector script: {_SCRIPT_PATH}")
    module = importlib.util.module_from_spec(spec)
    sys.modules["tokpulse_collector"] = module
    spec.loader.exec_module(module)
    _MODULE = module
    return module


def _dispatch(module, args: list[str]) -> int:
    if "--auto-update-prices" in args:
        return int(module.update_prices(auto=True) or 0)
    if "--update-prices" in args:
        code = int(module.update_prices() or 0)
        _load_collector(force_reload=True)
        return code
    if "--update-unknown" in args:
        code = int(module.update_unknown() or 0)
        _load_collector(force_reload=True)
        return code
    if "--import-grok-bot-usage" in args:
        return int(module.import_grok_bot_export() or 0)
    if "--clear-antigravity-history" in args:
        def _clear_ag_history(path):
            if os.path.exists(path):
                os.unlink(path)
            return True
        return 0 if module._with_antigravity_accounts_lock(_clear_ag_history) else 1
    if "--remove-antigravity-account" in args:
        import re
        idx = args.index("--remove-antigravity-account")
        account = args[idx + 1] if idx + 1 < len(args) else ""
        removed = bool(re.fullmatch(r"[a-f0-9]{64}", account)) and module.remove_antigravity_account(account, digest=True)
        print(json.dumps({"ok": removed}))
        return 0 if removed else 1
    if "--date-range" in args:
        idx = args.index("--date-range")
        if idx + 2 >= len(args):
            raise ValueError("--date-range YYYY-MM-DD YYYY-MM-DD")
        print(json.dumps(module.build_date_range(args[idx + 1], args[idx + 2]), ensure_ascii=False))
        return 0
    if "--dashboard" in args:
        module.dashboard()
        return 0
    if args == ["--antigravity-only"]:
        module.main_antigravity()
        return 0
    if "--quota-detail" in args:
        module.quota_detail()
        return 0
    if "--daily-costs" in args:
        module.daily_costs()
        return 0
    if "--write-sync" in args:
        return int(module.write_sync_snapshot() or 0)
    if "--projects" in args:
        module.projects(prefer_cache="--prefer-cache" in args, stream_ports="--stream-ports" in args)
        return 0
    if "--json" in args:
        module.main_json()
        return 0
    module.main()
    return 0


def _run_call(args: list[str], env: dict[str, str] | None) -> dict:
    started = time.perf_counter()
    module = _load_collector()
    saved_argv = list(sys.argv)
    saved_stdout = sys.stdout
    saved_stderr = sys.stderr
    saved_env: dict[str, str | None] = {}
    out_buf = io.StringIO()
    err_buf = io.StringIO()

    if env:
        for key, val in env.items():
            if not isinstance(key, str) or not isinstance(val, str):
                continue
            saved_env[key] = os.environ.get(key)
            os.environ[key] = val

    exit_code = 0
    ok = True
    error_msg = None
    try:
        sys.argv = [str(_SCRIPT_PATH), *args]
        sys.stdout = out_buf
        sys.stderr = err_buf
        exit_code = _dispatch(module, args)
        ok = exit_code == 0
    except SystemExit as exc:
        code = exc.code if isinstance(exc.code, int) else 1
        exit_code = code
        ok = code == 0
        if not ok:
            error_msg = f"Collector exited with code {code}"
    except Exception as exc:
        ok = False
        exit_code = 1
        error_msg = str(exc)
        err_buf.write(traceback.format_exc())
    finally:
        sys.stdout = saved_stdout
        sys.stderr = saved_stderr
        sys.argv = saved_argv
        for key, prev in saved_env.items():
            if prev is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = prev

    elapsed_ms = round((time.perf_counter() - started) * 1000.0, 2)
    return {
        "ok": ok,
        "exit_code": exit_code,
        "stdout": out_buf.getvalue(),
        "stderr": err_buf.getvalue(),
        "error": error_msg,
        "elapsed_ms": elapsed_ms,
        "pid": os.getpid(),
    }


def _send(payload: dict) -> None:
    line = json.dumps(payload, ensure_ascii=False)
    _PROTO_OUT.write(line + "\n")
    _PROTO_OUT.flush()


def main() -> int:
    _configure_stdio()
    # Preload usage.30s.py once at startup so the first UI refresh is already warm.
    preload_error = None
    try:
        _load_collector()
    except Exception:
        preload_error = traceback.format_exc()

    while True:
        raw_line = _PROTO_IN.readline()
        if not raw_line:
            break
        line = raw_line.strip()
        if not line:
            continue
        req_id = None
        try:
            req = json.loads(line)
            if not isinstance(req, dict):
                raise ValueError("Request must be a JSON object")
            req_id = req.get("id")
            op = req.get("op")
            if op == "ping":
                _send({
                    "id": req_id,
                    "ok": preload_error is None,
                    "pid": os.getpid(),
                    "warm": _MODULE is not None,
                    "error": preload_error,
                })
            elif op == "reload":
                _load_collector(force_reload=True)
                _send({"id": req_id, "ok": True, "pid": os.getpid(), "warm": True})
            elif op == "shutdown":
                _send({"id": req_id, "ok": True, "pid": os.getpid()})
                break
            elif op == "run":
                args = req.get("args") or []
                if not isinstance(args, list) or not all(isinstance(a, str) for a in args):
                    raise ValueError("args must be a list of strings")
                env = req.get("env")
                if env is not None and not isinstance(env, dict):
                    raise ValueError("env must be an object")
                res = _run_call(args, env)
                res["id"] = req_id
                _send(res)
            else:
                _send({"id": req_id, "ok": False, "error": f"Unknown op: {op}", "pid": os.getpid()})
        except Exception as exc:
            _send({
                "id": req_id,
                "ok": False,
                "error": str(exc),
                "stderr": traceback.format_exc(),
                "pid": os.getpid(),
            })
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
