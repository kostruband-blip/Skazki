#!/usr/bin/env python3
"""Офлайн-тесты gemini_dispatcher.py на поддельном сервере Gemini.

Сети и настоящих ключей не нужно: поднимается локальный HTTP-сервер, который
отвечает как models.list / generateContent (в том числе ошибками 401/403/404/429).

Запуск: python3 factory/tests/test_gemini_dispatcher.py
"""
import hashlib
import json
import os
import sys
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from unittest import mock

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import gemini_dispatcher as gd  # noqa: E402

KEY_A = "AIzaTEST-AAAA1111"
KEY_B = "AIzaTEST-BBBB2222"


class FakeGemini:
    """Поддельный Gemini: список моделей (с постраничкой) и generateContent."""

    def __init__(self):
        self.requests = []          # (path, headers, body)
        self.pages = {}             # pageToken -> payload
        self.generate = {}          # model -> (status, payload) — сценарий ответа
        self.generate_keyed = {}    # (key, model) -> (status, payload) — сценарий для конкретного ключа
        self.default_text = '{"title":"Т","text":"текст"}'
        self.fail_list = 0          # сколько первых запросов models.list уронить

    def handler(self):
        fake = self

        class H(BaseHTTPRequestHandler):
            def log_message(self, *a):  # тишина в тестах
                pass

            def _send(self, status, payload):
                raw = json.dumps(payload).encode("utf-8")
                self.send_response(status)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(raw)))
                self.end_headers()
                self.wfile.write(raw)

            def do_GET(self):
                fake.requests.append((self.path, dict(self.headers), ""))
                if "models" not in self.path:
                    return self._send(404, {"error": {"code": 404}})
                if fake.fail_list > 0:
                    fake.fail_list -= 1
                    return self._send(500, {"error": {"code": 500, "message": "boom"}})
                token = ""
                if "pageToken=" in self.path:
                    token = self.path.split("pageToken=")[1].split("&")[0]
                return self._send(200, fake.pages.get(token, {"models": []}))

            def do_POST(self):
                n = int(self.headers.get("Content-Length") or 0)
                body = self.rfile.read(n).decode("utf-8")
                fake.requests.append((self.path, dict(self.headers), body))
                model = self.path.rsplit("/", 1)[-1].split(":")[0]
                key = self.headers.get("x-goog-api-key") or self.headers.get("X-Goog-Api-Key") or ""
                status, payload = fake.generate_keyed.get((key, model)) or fake.generate.get(model) or (200, {
                    "candidates": [{"content": {"parts": [{"text": fake.default_text}]}}]
                })
                return self._send(status, payload)

        return H


def model(name, display=None, methods=("generateContent",)):
    return {"name": name, "displayName": display or name.split("/")[-1], "supportedGenerationMethods": list(methods)}


class Base(unittest.TestCase):
    def setUp(self):
        self.fake = FakeGemini()
        self.srv = HTTPServer(("127.0.0.1", 0), self.fake.handler())
        self.port = self.srv.server_address[1]
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        self.base = f"http://127.0.0.1:{self.port}/v1beta/models"
        gd.API_BASE = self.base
        gd.reset()
        self.env = mock.patch.dict(os.environ, {"GEMINI_API_KEY": KEY_A}, clear=True)
        self.env.start()
        self.sleep = mock.patch.object(time, "sleep", lambda *_a, **_k: None)  # пауза 7с не тормозит тесты
        self.sleep.start()
        self.addCleanup(self.env.stop)
        self.addCleanup(self.sleep.stop)
        self.addCleanup(self.srv.shutdown)
        self.addCleanup(lambda: setattr(gd, "API_BASE", "https://generativelanguage.googleapis.com/v1beta/models"))
        self.logs = []
        logpatch = mock.patch.object(gd, "_log", lambda m: self.logs.append(m))  # логи не шумят в тестах
        logpatch.start()
        self.addCleanup(logpatch.stop)


class KeysAndCells(Base):
    def test_нет_ключей_в_окружении(self):
        os.environ.clear()
        with self.assertRaises(RuntimeError) as e:
            gd._cells()
        self.assertEqual(str(e.exception), "No Gemini API keys found in environment")

    def test_ключи_уникальны_и_в_исходном_порядке(self):
        os.environ.update({"GEMINI_API_KEY": KEY_A, "GEMINI_API_KEY_2": "  " + KEY_B + "  ", "GEMINI_KEY": KEY_A, "GEMINI_KEY_3": ""})
        self.fake.pages[""] = {"models": [model("models/gemini-3.5-flash-lite")]}
        cells = gd._cells()
        tags = [c["tag"] for c in cells]
        self.assertEqual(tags, [gd._ktag(KEY_A), gd._ktag(KEY_B)], "порядок KEY_NAMES сохранён, дубли и пробелы убраны")
        self.assertTrue(all(c["key"] in (KEY_A, KEY_B) for c in cells), "ячейка несёт ключ по спецификации")
        self.assertTrue(all(c["tag"].startswith("key#") and len(c["tag"]) == 10 for c in cells), "тег — только хеш")

    def test_отбор_и_сортировка_моделей(self):
        self.fake.pages[""] = {"models": [
            model("models/gemini-4-pro"),
            model("models/gemini-2.5-flash"),                      # BAD: gemini-2.5-
            model("models/text-embedding-004", methods=("embedContent",)),
            model("models/gemini-nano-banana-3", "Nano Banana"),  # BAD: nano-banana
            model("models/gemini-3.5-flash-lite"),
            model("models/imagen-4", "Imagen 4"),                 # BAD: imagen
            model("models/gemini-3.8-flash"),
            model("models/gemini-embedding-001"),                 # BAD: embedding
        ]}
        cells = gd._cells()
        self.assertEqual([c["model"] for c in cells], ["gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-4-pro"])

    def test_постраничный_список_и_защита_от_цикла(self):
        self.fake.pages[""] = {"models": [model("models/gemini-3.5-flash-lite")], "nextPageToken": "p2"}
        self.fake.pages["p2"] = {"models": [model("models/gemini-3.8-flash")], "nextPageToken": "p2"}
        cells = gd._cells()
        self.assertEqual({c["model"] for c in cells}, {"gemini-3.5-flash-lite", "gemini-3.8-flash"})
        list_calls = [p for p, _h, _b in self.fake.requests if p.startswith("/v1beta/models")]
        self.assertLessEqual(len(list_calls), 3, "цикл pageToken не зацикливает запрос")

    def test_ошибка_списка_три_попытки_и_пустой_результат(self):
        self.fake.fail_list = 3
        with self.assertRaises(RuntimeError) as e:
            gd._cells()
        self.assertEqual(str(e.exception), "No text Gemini models available")
        list_calls = [p for p, _h, _b in self.fake.requests if p.startswith("/v1beta/models")]
        self.assertEqual(len(list_calls), 3, "ровно три попытки")

    def test_чередование_ячеек_между_ключами(self):
        os.environ["GEMINI_API_KEY_2"] = KEY_B
        self.fake.pages[""] = {"models": [model("models/gemini-3.5-flash-lite"), model("models/gemini-3.8-flash")]}
        cells = gd._cells()
        self.assertEqual(len(cells), 4)
        self.assertEqual([c["tag"] for c in cells], [gd._ktag(KEY_A), gd._ktag(KEY_B), gd._ktag(KEY_A), gd._ktag(KEY_B)])

    def test_кэш_списка_6_часов(self):
        self.fake.pages[""] = {"models": [model("models/gemini-3.5-flash-lite")]}
        gd._cells()
        n = len([p for p, _h, _b in self.fake.requests if p.startswith("/v1beta/models")])
        gd._cells()
        self.assertEqual(len([p for p, _h, _b in self.fake.requests if p.startswith("/v1beta/models")]), n, "повторного запроса нет")
        gd._ST["ts"] = time.monotonic() - 21601
        gd._cells()
        self.assertGreater(len([p for p, _h, _b in self.fake.requests if p.startswith("/v1beta/models")]), n, "через 6 часов список обновляется")


class Generate(Base):
    def setUp(self):
        super().setUp()
        self.fake.pages[""] = {"models": [model("models/gemini-3.5-flash-lite"), model("models/gemini-3.8-flash"), model("models/gemini-4-pro")]}

    def _gen_requests(self):
        return [r for r in self.fake.requests if ":generateContent" in r[0]]

    def test_тело_запроса_и_заголовки(self):
        out = gd.generate_content("привет", temperature=0.2, max_output_tokens=128, system_instruction="будь добрым")
        self.assertEqual(out["text"], '{"title":"Т","text":"текст"}')
        self.assertEqual(out["model"], "gemini-3.5-flash-lite")
        self.assertIn("response", out)
        path, headers, body = self._gen_requests()[0]
        self.assertEqual(path, "/v1beta/models/gemini-3.5-flash-lite:generateContent")
        self.assertNotIn(KEY_A, path, "ключа нет в URL")
        auth = {k.lower(): v for k, v in headers.items()}.get("x-goog-api-key")
        self.assertEqual(auth, KEY_A, "ключ уходит в заголовке x-goog-api-key")
        b = json.loads(body)
        self.assertEqual(b["contents"], [{"parts": [{"text": "привет"}]}])
        self.assertEqual(b["generationConfig"], {"temperature": 0.2, "maxOutputTokens": 128, "responseMimeType": "application/json"})
        self.assertEqual(b["systemInstruction"], {"parts": [{"text": "будь добрым"}]})

    def test_без_system_instruction_поля_нет(self):
        gd.generate_content("привет")
        b = json.loads(self._gen_requests()[0][2])
        assert_not = "systemInstruction" not in b
        self.assertTrue(assert_not)

    def test_склейка_частей_ответа(self):
        self.fake.generate["gemini-3.5-flash-lite"] = (200, {"candidates": [{"content": {"parts": [{"text": "раз"}, {"text": "два"}]}}]})
        self.assertEqual(gd.generate_content("x")["text"], "раздва")

    def test_липкий_курсор_после_успеха(self):
        gd.generate_content("x")
        self.assertEqual(gd._ST["cur"], 0, "успех на первой ячейке закрепил её, а не сдвинул на +1")
        gd._ST["cur"] = 1
        out = gd.generate_content("x")
        self.assertEqual(out["model"], "gemini-3.8-flash")
        self.assertEqual(gd._ST["cur"], 1, "курсор остался на успешной ячейке")

    def test_пустой_ответ_переходит_к_следующей_ячейке(self):
        self.fake.generate["gemini-3.5-flash-lite"] = (200, {"candidates": [{"content": {"parts": [{"text": "   "}]}}]})
        out = gd.generate_content("x")
        self.assertEqual(out["model"], "gemini-3.8-flash")
        self.assertEqual(gd._ST["cur"], 1)

    def test_429_уровень_ключа_пауза_и_переход_на_второй_ключ(self):
        os.environ["GEMINI_API_KEY_2"] = KEY_B
        self.fake.generate_keyed[(KEY_A, "gemini-3.5-flash-lite")] = (429, {"error": {"code": 429, "message": "Quota exceeded", "details": [{"retryDelay": "11s"}]}})
        out = gd.generate_content("x")
        ka, kb = gd._ktag(KEY_A), gd._ktag(KEY_B)
        self.assertGreater(gd._ST["kcd"].get(ka, 0), time.time() + 5, "пауза ключа взята из retryDelay (11s)")
        self.assertNotIn(kb, gd._ST["kcd"], "второй ключ не наказан")
        self.assertGreater(len(out["text"]), 0, "запрос выполнен второй ячейкой карусели")
        used = [dict((k.lower(), v) for k, v in h.items()).get("x-goog-api-key") for _p, h, _b in self._gen_requests()]
        self.assertEqual(used[0], KEY_A)
        self.assertIn(KEY_B, used, "после 429 на ключе A карусель пошла в ключ B")

    def test_429_per_model_пауза_ячейки_а_не_ключа(self):
        self.fake.generate["gemini-3.5-flash-lite"] = (429, {"error": {"code": 429, "message": "Quota exceeded for metric per model per_model"}})
        out = gd.generate_content("x")
        t = gd._ktag(KEY_A)
        self.assertNotIn(t, gd._ST["kcd"], "ключ целиком не наказывается")
        self.assertGreater(gd._ST["pcd"].get((t, "gemini-3.5-flash-lite"), 0), time.time() + 30)
        self.assertEqual(out["model"], "gemini-3.8-flash", "пошли в следующую модель")

    def test_401_пауза_ключа_на_час(self):
        self.fake.generate["gemini-3.5-flash-lite"] = (401, {"error": {"code": 401, "message": "API key not valid"}})
        with self.assertRaises(RuntimeError) as e:
            gd.generate_content("x")
        self.assertEqual(str(e.exception), "All carousel cells failed", "ключ пропущен целиком — это и есть принцип")
        self.assertGreater(gd._ST["kcd"][gd._ktag(KEY_A)], time.time() + 3000, "пауза ключа — час")

    def test_404_пауза_ячейки_на_час(self):
        self.fake.generate["gemini-3.5-flash-lite"] = (404, {"error": {"code": 404, "message": "model not found"}})
        out = gd.generate_content("x")
        self.assertEqual(out["model"], "gemini-3.8-flash")
        self.assertGreater(gd._ST["pcd"][(gd._ktag(KEY_A), "gemini-3.5-flash-lite")], time.time() + 3000)

    def test_прочее_60с_и_исключение_120с(self):
        self.fake.generate["gemini-3.5-flash-lite"] = (500, {"error": {"code": 500, "message": "internal"}})
        gd.generate_content("x")
        self.assertGreater(gd._ST["pcd"][(gd._ktag(KEY_A), "gemini-3.5-flash-lite")], time.time() + 30)
        gd.reset()
        gd.API_BASE = "http://127.0.0.1:1/v1beta/models"  # порт закрыт → исключение сети
        gd._ST.update(cells=[{"key": KEY_A, "tag": gd._ktag(KEY_A), "model": "gemini-3.5-flash-lite"}], ts=time.monotonic(), cur=0, nxt=0.0, pcd={}, kcd={})
        with self.assertRaises(RuntimeError):
            gd.generate_content("x")
        self.assertGreater(gd._ST["pcd"][(gd._ktag(KEY_A), "gemini-3.5-flash-lite")], time.time() + 100)

    def test_все_ячейки_упали(self):
        for m in ("gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-4-pro"):
            self.fake.generate[m] = (500, {"error": {"code": 500}})
        with self.assertRaises(RuntimeError) as e:
            gd.generate_content("x")
        self.assertEqual(str(e.exception), "All carousel cells failed")

    def test_в_логах_нет_ключей(self):
        logged = []
        with mock.patch.object(gd, "_log", lambda m: logged.append(m)):
            self.fake.generate["gemini-3.5-flash-lite"] = (403, {"error": {"code": 403, "message": "forbidden"}})
            with self.assertRaises(RuntimeError):   # ключ в паузе → все ячейки пропущены
                gd.generate_content("x")
            gd.reset()
            gd._cells()
        text = "\n".join(logged)
        self.assertNotIn(KEY_A, text, "сам ключ не логируется")
        self.assertNotIn("x-goog-api-key", text, "имя заголовка с ключом не логируется")
        self.assertIn("key#" + hashlib.sha256(KEY_A.encode()).hexdigest()[:6], text, "в логах только хеш-тег")

    def test_пауза_7_секунд_между_запросами(self):
        calls = []
        with mock.patch.object(time, "sleep", lambda s: calls.append(s)):
            gd.generate_content("x")
            gd.generate_content("x")
        self.assertTrue(any(abs(s) >= 0 for s in calls))
        self.assertGreater(gd._ST["nxt"], time.monotonic() + 5, "следующий запрос не раньше чем через 7 секунд")


if __name__ == "__main__":
    unittest.main(verbosity=2)
