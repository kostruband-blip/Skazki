#!/usr/bin/env python3
"""Диспетчер вызова Gemini REST API — карусель «модель × ключ».

Gemini в этом репозитории подключается ТОЛЬКО так:

  * ключи берутся из окружения по списку KEY_NAMES; сами ключи и заголовок
    x-goog-api-key никогда не попадают ни в код, ни в логи (в логах — только
    хеш-тег вида key#a1b2c3);
  * список моделей запрашивается у API и живёт 6 часов — имена моделей в коде
    не хардкодятся;
  * ячейка карусели — пара «ключ × модель»; обход идёт по кругу от липкого
    курсора: успех закрепляет рабочую ячейку, а не сдвигает её;
  * между любыми запросами выдерживается пауза 7 секунд;
  * ошибка уровня модели ставит на паузу ячейку, ошибка уровня ключа — ключ;
    у 429 задержка берётся из retryDelay ответа, 401/403/404 — час, прочее — минута.

Только стандартная библиотека Python, без внешних SDK.
"""
import hashlib
import json
import os
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

API_BASE = "https://generativelanguage.googleapis.com/v1beta/models"
KEY_NAMES = ("GEMINI_API_KEY", "GEMINI_API_KEY_2", "GEMINI_API_KEY_3", "GEMINI_API_KEY_4", "GEMINI_API_KEY_5", "GEMINI_KEY", "GEMINI_KEY_2", "GEMINI_KEY_3")
BAD = ("embedding", "embedcontent", "imagen", "imagegen", "image-generation", "text-to-speech", "tts", "audio", "speech", "transcription", "veo", "video", "lyria", "music", "robotics", "live-api", "image", "nano-banana", "omni", "antigravity", "deep-research", "computer-use", "transcribe", "gemini-2.5-")
_LOCK = threading.RLock()
_ST = {"cells": [], "ts": 0.0, "cur": 0, "nxt": 0.0, "pcd": {}, "kcd": {}}
_log = lambda m: print(f"[{time.strftime('%H:%M:%S')}] {m}", flush=True)
_ktag = lambda k: "key#" + hashlib.sha256(k.encode("utf-8")).hexdigest()[:6]

def _fetch_page(key, token):
    """Одна страница models.list. Бросает исключение, если все попытки не удались."""
    query = {"pageSize": 1000}
    if token:
        query["pageToken"] = token
    url = f"{API_BASE}?{urllib.parse.urlencode(query)}"
    req = urllib.request.Request(url, headers={"x-goog-api-key": key}, method="GET")
    last = None
    for attempt in range(1, 4):
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                return json.loads(resp.read().decode("utf-8", "replace"))
        except Exception as e:  # noqa: BLE001 — причина не важна, важна попытка
            last = e
            if attempt < 3:
                time.sleep(1.5)
    raise last


def _select_models(payloads):
    """Отбор текстовых моделей из ответов models.list + сортировка по принципу."""
    seen = {}
    for payload in payloads:
        for m in (payload.get("models") or []):
            if not isinstance(m, dict):
                continue
            methods = m.get("supportedGenerationMethods") or []
            if "generateContent" not in methods:
                continue
            name = str(m.get("name") or "")
            display = str(m.get("displayName") or "")
            low = (name + " " + display).lower()
            if any(bad in low for bad in BAD):
                continue
            short = name.split("/")[-1]
            if short:
                seen[short] = True
    return sorted(seen, key=lambda s: (0 if s.lower() == "gemini-3.5-flash-lite" else (1 if "flash" in s.lower() else 2), s))


def _list_for_key(key):
    """Все страницы models.list для одного ключа (защита от цикла по pageToken)."""
    payloads = []
    seen_tokens = set()
    token = ""
    while True:
        payload = _fetch_page(key, token)
        payloads.append(payload)
        token = str(payload.get("nextPageToken") or "")
        if not token or token in seen_tokens:
            break
        seen_tokens.add(token)
    return payloads


def _cells():
    """Живой список ячеек карусели: [{"key", "tag", "model"}, …] с кэшем на 6 часов."""
    with _LOCK:
        if _ST["cells"] and time.monotonic() - _ST["ts"] < 21600:
            return _ST["cells"]
        keys = list(dict.fromkeys(v for n in KEY_NAMES if (v := (os.environ.get(n) or "").strip())))
        if not keys:
            raise RuntimeError("No Gemini API keys found in environment")
        groups = []
        for k in keys:
            try:
                sel = _select_models(_list_for_key(k))
            except Exception as e:  # noqa: BLE001 — ключ может быть битым, карусель живёт дальше
                _log(f"models.list {_ktag(k)}: failed {type(e).__name__}")
                sel = []
            _log(f"models.list {_ktag(k)}: selected={len(sel)}")
            groups.append([{"key": k, "tag": _ktag(k), "model": m} for m in sel])
        cells = [g[i] for i in range(max((len(g) for g in groups), default=0)) for g in groups if i < len(g)]
        if not cells:
            raise RuntimeError("No text Gemini models available")
        _ST.update(cells=cells, ts=time.monotonic(), cur=_ST["cur"] % len(cells))
        return cells


def _body(prompt, temperature, max_output_tokens, system_instruction):
    body = {
        "contents": [{"parts": [{"text": str(prompt)}]}],
        "generationConfig": {
            "temperature": temperature,
            "maxOutputTokens": max_output_tokens,
            "responseMimeType": "application/json",
        },
    }
    if system_instruction:
        body["systemInstruction"] = {"parts": [{"text": str(system_instruction)}]}
    return body


def _text_of(data):
    try:
        parts = data["candidates"][0]["content"]["parts"]
    except (KeyError, IndexError, TypeError):
        return ""
    if not isinstance(parts, list):
        return ""
    return "".join(str(x.get("text", "")) for x in parts if isinstance(x, dict))


def _classify(he):
    """(уровень, секунды паузы): 'model' — пауза ячейки, 'key' — пауза ключа."""
    eb = he.read().decode("utf-8", "replace").lower()
    if any(s in eb for s in ("per_model", "permodel", "per-model", "per model")):
        sc = "model"
    elif he.code in (401, 403, 429):
        sc = "key"
    else:
        sc = "model"
    rm = re.search(r'"retrydelay"\s*:\s*"(\d+(?:\.\d+)?)s"', eb) or re.search(r"retry in (\d+(?:\.\d+)?)s", eb)
    if he.code == 429 and rm:
        sec = float(rm.group(1))
    elif he.code in (401, 403, 404):
        sec = 3600.0
    else:
        sec = 60.0
    return sc, sec


def generate_content(prompt, temperature=0.1, max_output_tokens=4096, system_instruction=None, **kwargs):
    """Один вызов generateContent через карусель. Успех → {"text", "model", "response"}."""
    cells = _cells()
    with _LOCK:
        order = cells[_ST["cur"]:] + cells[:_ST["cur"]]
    body = _body(prompt, temperature, max_output_tokens, system_instruction)
    payload = json.dumps(body).encode("utf-8")
    skip = set()
    for i, c in enumerate(order, 1):
        t, m = c["tag"], c["model"]
        now = time.time()
        if t in skip or _ST["kcd"].get(t, 0) > now or _ST["pcd"].get((t, m), 0) > now:
            continue
        with _LOCK:
            time.sleep(max(0.0, _ST["nxt"] - time.monotonic()))
            _ST["nxt"] = time.monotonic() + 7.0
        req = urllib.request.Request(
            f"{API_BASE}/{m}:generateContent",
            data=payload,
            headers={"Content-Type": "application/json", "x-goog-api-key": c["key"]},
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=45) as resp:
                d = json.loads(resp.read().decode("utf-8", "replace"))
            txt = _text_of(d)
            if not txt.strip():
                _log(f"cell {i}/{len(order)} {t} {m}: empty")
                continue
            with _LOCK:
                if c in cells:
                    _ST["cur"] = cells.index(c)
            _log(f"cell {i}/{len(order)} {t} {m}: ok chars={len(txt)}")
            return {"text": txt, "model": m, "response": d}
        except urllib.error.HTTPError as he:
            sc, sec = _classify(he)
            if sc == "key":
                _ST["kcd"][t] = time.time() + sec
                skip.add(t)
            else:
                _ST["pcd"][(t, m)] = time.time() + sec
            _log(f"cell {i}/{len(order)} {t} {m}: http {he.code} → {sc} pause {int(sec)}s")
        except Exception as e:  # noqa: BLE001 — сеть/формат: пауза ячейки, идём дальше
            _ST["pcd"][(t, m)] = time.time() + 120.0
            _log(f"cell {i}/{len(order)} {t} {m}: {type(e).__name__} → model pause 120s")
    raise RuntimeError("All carousel cells failed")


def reset():
    """Сброс состояния карусели (для тестов и ручного перезапуска списка моделей)."""
    with _LOCK:
        _ST.update(cells=[], ts=0.0, cur=0, nxt=0.0, pcd={}, kcd={})
