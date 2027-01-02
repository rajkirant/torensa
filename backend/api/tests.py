import json
import logging
import os
from unittest.mock import Mock, patch

import requests
from django.contrib.auth.models import User
from django.test import Client, SimpleTestCase, TestCase
from .views.subtitle_download_views import (
    ERROR_DOWNLOAD_FAILED,
    ERROR_INVALID_URL,
    ERROR_SUBTITLES_NOT_FOUND,
    ERROR_VIDEO_UNAVAILABLE,
    _failure_reason,
    _vtt_to_srt,
)
from .views.tool_chat_views import _build_context
from .youtube_captions import is_youtube_url, segments_to_srt
from .models import Habit, HabitLog, StudyGroup, StudyNote, TodoCategory, TodoItem


class SubtitleDownloadTests(TestCase):
    def test_failure_reason_sorts_yt_dlp_errors(self):
        cases = {
            "ERROR: [youtube] abc: Sign in to confirm you're not a bot.": "blocked",
            "ERROR: unable to download video data: HTTP Error 429: Too Many Requests": "blocked",
            "ERROR: [youtube] abc: Sign in to confirm your age.": "unavailable",
            "ERROR: [youtube] abc: Video unavailable": "unavailable",
            "[youtube] This video is unavailable No video formats found!": "unavailable",
            "No video formats found! Requested format is not available": "failed",
            "ERROR: [youtube] abc: Private video": "unavailable",
            "ERROR: something unexpected": "failed",
        }
        for message, reason in cases.items():
            with self.subTest(message=message):
                self.assertEqual(_failure_reason(Exception(message)), reason)

    def test_vtt_is_converted_to_srt_without_vtt_settings(self):
        contents = (
            "WEBVTT\n\n"
            "00:00:01.000 --> 00:00:02.500 align:start\n"
            "Hello world\n"
        )

        self.assertEqual(
            _vtt_to_srt(contents),
            "1\n00:00:01,000 --> 00:00:02,500\nHello world\n",
        )


class YoutubeCaptionsTests(TestCase):
    """The subtitle downloader's YouTube path; no test calls the real API."""

    URL = "https://www.youtube.com/watch?v=jNQXAC9IVRw"
    SEGMENTS = [
        {"start": 1.2, "duration": 5, "text": "Hello\n\nworld"},
        {"start": 3.5, "duration": 1.25, "text": "Second line"},
    ]

    def _reply(self, status=200, **body):
        reply = Mock(status_code=status)
        reply.json.return_value = body
        return reply

    def _found(self, language="en"):
        return self._reply(
            success=True,
            data={"title": "Me at the zoo", "language_code": language, "segments": self.SEGMENTS},
        )

    def _post(self, replies, url=URL, language="en", key="test-key"):
        with patch.dict(os.environ, {"GETYOUTUBETRANSCRIPT_API_KEY": key}), patch(
            "api.youtube_captions.requests.get", side_effect=replies
        ) as get, self.assertLogs("api.views.subtitle_download_views", "WARNING") as logs:
            logging.getLogger("api.views.subtitle_download_views").warning("keeps assertLogs happy")
            response = self.client.post(
                "/api/subtitle-download/",
                data=json.dumps({"url": url, "language": language}),
                content_type="application/json",
            )
        self.assertNotIn("test-key", " ".join(logs.output))
        return response, get

    def test_youtube_link_is_answered_as_srt(self):
        response, get = self._post([self._found()])
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.content.decode(),
            "1\n00:00:01,200 --> 00:00:03,500\nHello\nworld\n\n"
            "2\n00:00:03,500 --> 00:00:04,750\nSecond line\n",
        )
        self.assertEqual(
            response["Content-Disposition"], 'attachment; filename="Me at the zoo.en.srt"'
        )
        self.assertEqual(get.call_args.kwargs["headers"], {"Authorization": "Bearer test-key"})

    def test_other_language_is_asked_for_as_a_translation(self):
        response, get = self._post([self._found("en"), self._found("en")], language="es")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(get.call_count, 2)
        self.assertEqual(get.call_args.kwargs["params"]["translate"], "es")

    def test_unknown_language_means_no_subtitles(self):
        refused = self._reply(400, success=False, code="BAD_REQUEST")
        response, _ = self._post([self._found("en"), refused], language="qq")
        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json()["error"], ERROR_SUBTITLES_NOT_FOUND)

    def test_regional_track_is_not_translated(self):
        response, get = self._post([self._found("pt-BR")], language="pt")
        self.assertEqual((response.status_code, get.call_count), (200, 1))

    def test_failures_keep_the_existing_messages(self):
        cases = [
            ((404, "TRANSCRIPT_DISABLED"), 404, ERROR_SUBTITLES_NOT_FOUND),
            ((404, "VIDEO_UNAVAILABLE"), 404, ERROR_VIDEO_UNAVAILABLE),
            ((400, "INVALID_URL"), 400, ERROR_INVALID_URL),
            ((401, "INVALID_API_KEY"), 502, ERROR_DOWNLOAD_FAILED),
            ((402, "PAYMENT_REQUIRED"), 502, ERROR_DOWNLOAD_FAILED),
            ((503, "UPSTREAM_UNAVAILABLE"), 502, ERROR_DOWNLOAD_FAILED),
        ]
        for (status, code), expected_status, message in cases:
            with self.subTest(code=code):
                response, _ = self._post([self._reply(status, success=False, code=code)])
                self.assertEqual(response.status_code, expected_status)
                self.assertEqual(response.json()["error"], message)
        response, _ = self._post([requests.Timeout("too slow")])
        self.assertEqual((response.status_code, response.json()["reason"]), (502, "failed"))

    def test_other_sites_and_a_missing_key_stay_with_yt_dlp(self):
        for url, key in (("https://vimeo.com/76979871", "test-key"), (self.URL, "")):
            with self.subTest(url=url), patch(
                "api.views.subtitle_download_views._download_subtitles",
                side_effect=Exception("Video unavailable"),
            ) as download:
                response, get = self._post([], url=url, key=key)
                self.assertEqual(response.status_code, 404)
                self.assertTrue(download.called)
                self.assertFalse(get.called)

    def test_only_youtube_hosts_count_as_youtube(self):
        for url in (self.URL, "https://youtu.be/x", "https://m.youtube.com/shorts/x"):
            self.assertTrue(is_youtube_url(url), url)
        for url in ("https://notyoutube.com/x", "https://youtube.com.evil.test/x", "https://[bad"):
            self.assertFalse(is_youtube_url(url), url)

    def test_empty_segments_are_left_out(self):
        self.assertEqual(segments_to_srt([{"start": 0, "duration": 1, "text": " "}]), "")


class TodoApiTests(TestCase):
    def setUp(self):
        self.client = Client(enforce_csrf_checks=True)
        self.user = User.objects.create_user(username="todo-user", password="StrongPass123!")
        self.other_user = User.objects.create_user(username="other-user", password="StrongPass123!")
        self.client.force_login(self.user)

    def _csrf(self):
        return self.client.get("/api/me/").json()["csrfToken"]

    def test_todo_crud_is_persistent_and_user_scoped(self):
        token = self._csrf()
        category_response = self.client.post(
            "/api/todo/categories/",
            data=json.dumps({"name": "Work"}),
            content_type="application/json",
            HTTP_X_CSRFTOKEN=token,
        )
        self.assertEqual(category_response.status_code, 201)
        category_id = category_response.json()["id"]

        item_response = self.client.post(
            f"/api/todo/categories/{category_id}/items/",
            data=json.dumps({"text": "Ship feature"}),
            content_type="application/json",
            HTTP_X_CSRFTOKEN=token,
        )
        self.assertEqual(item_response.status_code, 201)
        item_id = item_response.json()["id"]

        toggle_response = self.client.patch(
            f"/api/todo/items/{item_id}/",
            data=json.dumps({"completed": True}),
            content_type="application/json",
            HTTP_X_CSRFTOKEN=token,
        )
        self.assertEqual(toggle_response.status_code, 200)
        self.assertTrue(toggle_response.json()["completed"])

        self.assertEqual(self.client.get("/api/todo/categories/").json()[0]["items"][0]["text"], "Ship feature")
        self.client.logout()
        self.client.force_login(self.other_user)
        self.assertEqual(self.client.get("/api/todo/categories/").json(), [])

    def test_note_on_completed_item(self):
        category = TodoCategory.objects.create(user=self.user, name="Work")
        item = TodoItem.objects.create(category=category, text="Ship feature")
        token = self._csrf()

        def patch(data):
            return self.client.patch(
                f"/api/todo/items/{item.id}/",
                data=json.dumps(data),
                content_type="application/json",
                HTTP_X_CSRFTOKEN=token,
            )

        # Only completed items take a note.
        self.assertEqual(patch({"note": "Done in v2"}).status_code, 400)
        self.assertEqual(patch({"completed": True}).json()["note"], "")
        self.assertEqual(patch({"note": "  Done in v2 "}).json()["note"], "Done in v2")
        self.assertEqual(patch({"note": "x" * 501}).status_code, 400)
        self.assertEqual(patch({}).status_code, 400)
        self.assertEqual(
            self.client.get("/api/todo/categories/").json()[0]["items"][0]["note"],
            "Done in v2",
        )

        # Unchecking keeps the note; an empty note clears it.
        unchecked = patch({"completed": False}).json()
        self.assertEqual((unchecked["completed"], unchecked["note"]), (False, "Done in v2"))
        self.assertEqual(patch({"note": ""}).json()["note"], "")

    def test_deleting_category_cascades_items(self):
        category = TodoCategory.objects.create(user=self.user, name="Home")
        TodoItem.objects.create(category=category, text="Clean")
        token = self._csrf()
        response = self.client.delete(
            f"/api/todo/categories/{category.id}/",
            HTTP_X_CSRFTOKEN=token,
        )
        self.assertEqual(response.status_code, 200)
        self.assertFalse(TodoItem.objects.filter(category=category).exists())


class HabitApiTests(TestCase):
    def setUp(self):
        self.client = Client(enforce_csrf_checks=True)
        self.user = User.objects.create_user(username="habit-user", password="StrongPass123!")
        self.client.force_login(self.user)

    def _csrf(self):
        return self.client.get("/api/me/").json()["csrfToken"]

    def test_deleting_habit_keeps_points_on_past_days(self):
        habit = Habit.objects.create(user=self.user, name="Run", points=5)
        other = Habit.objects.create(user=self.user, name="Read", points=2)
        for day in ("2026-10-24", "2026-10-25", "2026-10-26"):
            HabitLog.objects.create(user=self.user, habit=habit, date=day)
        token = self._csrf()

        response = self.client.delete(
            f"/api/habits/{habit.id}/?today=2026-10-26",
            HTTP_X_CSRFTOKEN=token,
        )
        self.assertEqual(response.status_code, 200)

        # Past ticks stay; today's tick goes with the habit.
        logs = self.client.get("/api/habits/logs/?days=14&today=2026-10-26").json()
        self.assertEqual(logs, {"2026-10-24": [habit.id], "2026-10-25": [habit.id]})

        # The deleted habit leaves the list but its points stay available.
        self.assertEqual([h["id"] for h in self.client.get("/api/habits/").json()], [other.id])
        with_deleted = self.client.get("/api/habits/?include_deleted=1").json()
        self.assertEqual(
            {(h["id"], h["points"], h["deleted"]) for h in with_deleted},
            {(other.id, 2, False), (habit.id, 5, True)},
        )

        # A deleted habit can no longer be ticked or deleted again.
        toggle = self.client.post(
            f"/api/habits/{habit.id}/toggle/",
            data=json.dumps({"date": "2026-10-26"}),
            content_type="application/json",
            HTTP_X_CSRFTOKEN=token,
        )
        self.assertEqual(toggle.status_code, 404)
        again = self.client.delete(f"/api/habits/{habit.id}/", HTTP_X_CSRFTOKEN=token)
        self.assertEqual(again.status_code, 404)


class CoverLetterApiTests(TestCase):
    def setUp(self):
        self.client = Client(enforce_csrf_checks=True)
        self.user = User.objects.create_user(username="letter-user", password="StrongPass123!")
        self.other_user = User.objects.create_user(username="letter-other", password="StrongPass123!")
        self.client.force_login(self.user)

    def _csrf(self):
        return self.client.get("/api/me/").json()["csrfToken"]

    def _send(self, method, url, data, token):
        return getattr(self.client, method)(
            url, data=json.dumps(data), content_type="application/json", HTTP_X_CSRFTOKEN=token
        )

    def test_saved_letters_are_user_scoped(self):
        token = self._csrf()
        created = self._send(
            "post",
            "/api/cover-letters/",
            {"title": "Contoso - .NET", "content": "Dear Sir,", "state": {"templateId": "professional"}},
            token,
        )
        self.assertEqual(created.status_code, 201)
        letter_id = created.json()["id"]

        self.assertEqual([l["title"] for l in self.client.get("/api/cover-letters/").json()], ["Contoso - .NET"])
        detail = self.client.get(f"/api/cover-letters/{letter_id}/").json()
        self.assertEqual((detail["content"], detail["state"]), ("Dear Sir,", {"templateId": "professional"}))

        updated = self._send("patch", f"/api/cover-letters/{letter_id}/", {"content": "Dear Madam,"}, token)
        self.assertEqual(updated.json()["content"], "Dear Madam,")
        self.assertEqual(self._send("post", "/api/cover-letters/", {"title": "x", "content": " "}, token).status_code, 400)

        self.client.logout()
        self.client.force_login(self.other_user)
        self.assertEqual(self.client.get("/api/cover-letters/").json(), [])
        self.assertEqual(self.client.get(f"/api/cover-letters/{letter_id}/").status_code, 404)
        self.client.logout()
        self.assertEqual(self.client.get("/api/cover-letters/").status_code, 403)

    def test_templates_are_user_scoped(self):
        token = self._csrf()
        created = self._send(
            "post",
            "/api/cover-letter-templates/",
            {"name": "  .NET roles ", "body": "Dear {{hiringManager}},"},
            token,
        )
        self.assertEqual(created.status_code, 201)
        template_id = created.json()["id"]
        self.assertEqual(created.json()["name"], ".NET roles")

        updated = self._send(
            "patch", f"/api/cover-letter-templates/{template_id}/", {"body": "Hi {{hiringManager}},"}, token
        )
        self.assertEqual(updated.json()["body"], "Hi {{hiringManager}},")
        self.assertEqual(updated.json()["options"], [])

        option = {"key": "customStudy", "label": "Study", "text": "I am studying an MSc."}
        with_option = self._send(
            "patch", f"/api/cover-letter-templates/{template_id}/", {"options": [option]}, token
        )
        self.assertEqual(with_option.json()["options"], [option])
        bad = self._send(
            "patch", f"/api/cover-letter-templates/{template_id}/", {"options": [{"key": "a b", "label": "x"}]}, token
        )
        self.assertEqual(bad.status_code, 400)
        self.assertEqual(
            [(t["name"], t["body"]) for t in self.client.get("/api/cover-letter-templates/").json()],
            [(".NET roles", "Hi {{hiringManager}},")],
        )
        self.assertEqual(
            self._send("post", "/api/cover-letter-templates/", {"name": "", "body": "x"}, token).status_code, 400
        )

        self.client.logout()
        self.client.force_login(self.other_user)
        self.assertEqual(self.client.get("/api/cover-letter-templates/").json(), [])
        other_token = self._csrf()
        self.assertEqual(
            self.client.delete(f"/api/cover-letter-templates/{template_id}/", HTTP_X_CSRFTOKEN=other_token).status_code,
            404,
        )

    def test_tailor_returns_text(self):
        from unittest import mock

        token = self._csrf()
        with mock.patch(
            "api.views.cover_letter_views._call_cover_letter_model",
            return_value=("Tailored letter", "test-model"),
        ) as model:
            response = self._send(
                "post",
                "/ai/cover-letter-tailor/",
                {"coverLetter": "Original letter", "jobDescription": "A .NET role"},
                token,
            )
        self.assertEqual(response.json(), {"coverLetter": "Tailored letter", "model": "test-model"})
        model.assert_called_once_with("Original letter", "A .NET role")
        missing = self._send("post", "/ai/cover-letter-tailor/", {"coverLetter": "x"}, token)
        self.assertEqual(missing.status_code, 400)

    def test_docx_round_trip(self):
        token = self._csrf()
        response = self._send(
            "post", "/api/cover-letters/docx/", {"content": "Raj Kiran\nraj@example.com\n\nDear team,"}, token
        )
        self.assertEqual(response.status_code, 200)
        from django.core.files.uploadedfile import SimpleUploadedFile

        upload = SimpleUploadedFile(
            "letter.docx",
            response.content,
            content_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        )
        opened = self.client.post("/ai/cover-letter-tailor/", {"file": upload}, HTTP_X_CSRFTOKEN=token)
        self.assertEqual(opened.json()["coverLetter"], "Raj Kiran\nraj@example.com\n\nDear team,")


class PublicChatbotErrorTests(TestCase):
    def test_bedrock_failure_reports_its_code(self):
        from unittest import mock

        from botocore.exceptions import ClientError

        from .models import CustomChatbot

        owner = User.objects.create_user(username="bot-owner", password="StrongPass123!")
        bot = CustomChatbot.objects.create(user=owner, name="Shop", metadata_text="We sell shoes.", public_id="pubTest123")
        error = ClientError(
            {"Error": {"Code": "ResourceNotFoundException", "Message": "Model is end of life"}},
            "InvokeModel",
        )
        client = mock.Mock()
        client.invoke_model.side_effect = error
        with mock.patch("api.views.custom_chatbot_views._bedrock_client", return_value=client), self.assertLogs(
            "api", level="WARNING"
        ) as logs:
            response = Client().post(
                f"/api/chatbots/{bot.public_id}/public/chat/",
                data=json.dumps({"message": "hi"}),
                content_type="application/json",
            )
        self.assertEqual(response.status_code, 502)
        self.assertEqual(response.json()["code"], "ResourceNotFoundException")
        self.assertIn("model", response.json())
        self.assertNotIn("details", response.json())
        self.assertTrue(any("ResourceNotFoundException" in line for line in logs.output))


class BedrockFallbackTests(TestCase):
    def _error(self, code, message=""):
        from botocore.exceptions import ClientError

        return ClientError({"Error": {"Code": code, "Message": message}}, "InvokeModel")

    def test_unavailable_model_falls_back_in_order(self):
        from unittest import mock

        from .bedrock import FALLBACK_MODEL_IDS, invoke_claude

        client = mock.Mock()
        client.invoke_model.side_effect = [self._error("ResourceNotFoundException"), "ok"]
        with self.assertLogs("api.bedrock", level="WARNING"):
            self.assertEqual(invoke_claude(client, "anthropic.claude-3-haiku-20240307-v1:0", "{}"), "ok")
        self.assertEqual(
            [call.kwargs["modelId"] for call in client.invoke_model.call_args_list],
            ["anthropic.claude-3-haiku-20240307-v1:0", FALLBACK_MODEL_IDS[0]],
        )

    def test_end_of_life_validation_error_falls_back(self):
        from unittest import mock

        from .bedrock import invoke_claude

        client = mock.Mock()
        client.invoke_model.side_effect = [
            self._error("ValidationException", "This model version has reached the end of its life."),
            "ok",
        ]
        with self.assertLogs("api.bedrock", level="WARNING"):
            self.assertEqual(invoke_claude(client, "old-model", "{}"), "ok")

    def test_other_errors_are_not_retried(self):
        from unittest import mock

        from .bedrock import invoke_claude

        client = mock.Mock()
        client.invoke_model.side_effect = self._error("ThrottlingException")
        with self.assertRaises(Exception):
            invoke_claude(client, "old-model", "{}")
        self.assertEqual(client.invoke_model.call_count, 1)

    def test_last_error_raised_when_every_model_fails(self):
        from unittest import mock

        from .bedrock import FALLBACK_MODEL_IDS, invoke_claude

        client = mock.Mock()
        client.invoke_model.side_effect = self._error("AccessDeniedException")
        with self.assertLogs("api.bedrock", level="WARNING"), self.assertRaises(Exception):
            invoke_claude(client, "old-model", "{}")
        self.assertEqual(client.invoke_model.call_count, 1 + len(FALLBACK_MODEL_IDS))

    def test_public_chatbot_answers_through_fallback(self):
        import io
        from unittest import mock

        from .models import CustomChatbot

        owner = User.objects.create_user(username="bot-owner2", password="StrongPass123!")
        bot = CustomChatbot.objects.create(user=owner, name="Shop", metadata_text="We sell shoes.", public_id="pubFallback1")
        answer = {"body": io.BytesIO(json.dumps({"content": [{"text": "Hello! We sell shoes."}]}).encode())}
        client = mock.Mock()
        client.invoke_model.side_effect = [self._error("ResourceNotFoundException"), answer]
        with mock.patch("api.views.custom_chatbot_views._bedrock_client", return_value=client), self.assertLogs(
            "api.bedrock", level="WARNING"
        ):
            response = Client().post(
                f"/api/chatbots/{bot.public_id}/public/chat/",
                data=json.dumps({"message": "hi"}),
                content_type="application/json",
            )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["answer"], "Hello! We sell shoes.")


class BirthdayCakeTests(TestCase):
    """With CAKE_IMAGE_PROVIDER=huggingface: Hugging Face first, then the AI Image Generator's provider."""

    URL = "/ai/birthday-cake/"

    def setUp(self):
        patcher = patch.dict(os.environ, {"CAKE_IMAGE_PROVIDER": "huggingface", "HUGGINGFACE_API_TOKEN": os.environ.get("HUGGINGFACE_API_TOKEN", "test-token")})
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_bedrock_by_default(self):
        with patch.dict(os.environ, {"CAKE_IMAGE_PROVIDER": ""}), \
             patch("api.views.birthday_cake_views._generate_with_huggingface") as hf, \
             patch("api.views.birthday_cake_views.generate_image", return_value=("QUJD", "stability.stable-image-core-v1:1")):
            response = self._post()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["provider"], "fallback")
        hf.assert_not_called()

    def _post(self):
        return Client().post(
            self.URL,
            data=json.dumps({"name": "Asha", "age": 7, "theme": "unicorn"}),
            content_type="application/json",
        )

    def _hf_error(self, code):
        import io
        import urllib.error

        return urllib.error.HTTPError("https://router.huggingface.co", code, "error", {}, io.BytesIO(b'{"error":"x"}'))

    def test_huggingface_image_is_used(self):
        import io
        from email.message import Message
        from unittest import mock

        headers = Message()
        headers["Content-Type"] = "image/jpeg"
        reply = mock.MagicMock()
        reply.__enter__.return_value = mock.Mock(headers=headers, read=mock.Mock(return_value=b"\xff\xd8jpeg"))
        with mock.patch.dict("os.environ", {"HUGGINGFACE_API_TOKEN": "hf_x"}), mock.patch(
            "urllib.request.urlopen", return_value=reply
        ), mock.patch("api.views.birthday_cake_views.generate_image") as fallback:
            response = self._post()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["provider"], "huggingface")
        fallback.assert_not_called()

    def test_falls_back_when_huggingface_refuses(self):
        from unittest import mock

        with mock.patch.dict("os.environ", {"HUGGINGFACE_API_TOKEN": "hf_x"}), mock.patch(
            "urllib.request.urlopen", side_effect=self._hf_error(402)
        ), mock.patch(
            "api.views.birthday_cake_views.generate_image", return_value=("cGluZw==", "stability.stable-image-core-v1:1")
        ) as fallback, self.assertLogs("api.views.birthday_cake_views", level="WARNING"):
            response = self._post()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["provider"], "fallback")
        self.assertEqual(response.json()["image"], "cGluZw==")
        self.assertIn("Asha", fallback.call_args.args[0])

    def test_falls_back_without_token(self):
        from unittest import mock

        with mock.patch.dict("os.environ", {"HUGGINGFACE_API_TOKEN": ""}), mock.patch(
            "api.views.birthday_cake_views.generate_image", return_value=("cGluZw==", "m")
        ):
            response = self._post()
        self.assertEqual(response.json()["provider"], "fallback")

    def test_reports_both_failures(self):
        from unittest import mock

        from .views.image_generate_views import ImageGenerationError

        with mock.patch.dict("os.environ", {"HUGGINGFACE_API_TOKEN": "hf_x"}), mock.patch(
            "urllib.request.urlopen", side_effect=self._hf_error(404)
        ), mock.patch(
            "api.views.birthday_cake_views.generate_image",
            side_effect=ImageGenerationError("failed", "AccessDeniedException"),
        ), self.assertLogs("api.views.birthday_cake_views", level="WARNING"):
            response = self._post()
        self.assertEqual(response.status_code, 502)
        self.assertTrue(response.json()["code"].startswith("huggingface_http_404"))
        self.assertEqual(response.json()["fallbackCode"], "AccessDeniedException")


class ImageGenerateTests(TestCase):
    def test_bedrock_image_and_error(self):
        import base64
        import io
        from unittest import mock

        from botocore.exceptions import ClientError
        from PIL import Image

        png = io.BytesIO()
        Image.new("RGB", (64, 64), "pink").save(png, format="PNG")
        image_b64 = base64.b64encode(png.getvalue()).decode()
        client = mock.Mock()
        client.invoke_model.return_value = {"body": io.BytesIO(json.dumps({"images": [image_b64]}).encode())}
        with mock.patch.dict("os.environ", {"IMAGE_PROVIDER": "bedrock"}), mock.patch("boto3.client", return_value=client):
            ok = Client().post("/ai/image-generate/", data=json.dumps({"prompt": "a cat"}), content_type="application/json")
        self.assertEqual(ok.status_code, 200)
        self.assertEqual(Image.open(io.BytesIO(base64.b64decode(ok.json()["image"]))).size, (512, 512))

        # An optional size of 1024 returns the full-size image; other sizes give 512.
        for asked, expected in ((1024, (1024, 1024)), (4096, (512, 512))):
            client.invoke_model.return_value = {"body": io.BytesIO(json.dumps({"images": [image_b64]}).encode())}
            with mock.patch.dict("os.environ", {"IMAGE_PROVIDER": "bedrock"}), mock.patch(
                "boto3.client", return_value=client
            ):
                sized = Client().post(
                    "/ai/image-generate/",
                    data=json.dumps({"prompt": "a cat", "size": asked}),
                    content_type="application/json",
                )
            self.assertEqual(Image.open(io.BytesIO(base64.b64decode(sized.json()["image"]))).size, expected)

        client.invoke_model.side_effect = ClientError({"Error": {"Code": "ValidationException", "Message": "x"}}, "InvokeModel")
        with mock.patch.dict("os.environ", {"IMAGE_PROVIDER": "bedrock"}), mock.patch("boto3.client", return_value=client):
            failed = Client().post("/ai/image-generate/", data=json.dumps({"prompt": "a cat"}), content_type="application/json")
        self.assertEqual(failed.status_code, 502)
        from .views.tool_chat_static import ERROR_ASSISTANT_REQUEST_FAILED

        # Same response as before generate_image() was extracted.
        self.assertEqual(failed.json(), {"error": ERROR_ASSISTANT_REQUEST_FAILED})


    def test_cloudflare_image_then_bedrock_fallback(self):
        import base64
        import io
        import urllib.error
        from unittest import mock

        from PIL import Image

        jpg = io.BytesIO()
        Image.new("RGB", (1024, 1024), "pink").save(jpg, format="JPEG")
        reply = mock.MagicMock()
        reply.__enter__.return_value.read.return_value = json.dumps(
            {"success": True, "result": {"image": base64.b64encode(jpg.getvalue()).decode()}}
        ).encode()
        env = {"IMAGE_PROVIDER": "", "CLOUDFLARE_ACCOUNT_ID": "acc", "CLOUDFLARE_API_TOKEN": "tok"}
        with mock.patch.dict("os.environ", env), mock.patch("urllib.request.urlopen", return_value=reply) as call:
            ok = Client().post("/ai/image-generate/", data=json.dumps({"prompt": "a cake"}), content_type="application/json")
        self.assertEqual(ok.status_code, 200)
        self.assertIn("/accounts/acc/ai/run/@cf/black-forest-labs/flux-1-schnell", call.call_args.args[0].full_url)
        self.assertEqual(Image.open(io.BytesIO(base64.b64decode(ok.json()["image"]))).size, (512, 512))

        quota = urllib.error.HTTPError("https://api.cloudflare.com", 429, "x", {}, io.BytesIO(b"{}"))
        with mock.patch.dict("os.environ", env), mock.patch("urllib.request.urlopen", side_effect=quota), mock.patch(
            "api.views.image_generate_views._generate_with_bedrock", return_value=("cGluZw==", "bedrock-model")
        ), self.assertLogs("api.views.image_generate_views", level="WARNING"):
            fallback = Client().post("/ai/image-generate/", data=json.dumps({"prompt": "a cake"}), content_type="application/json")
        self.assertEqual(fallback.status_code, 200)
        self.assertEqual(fallback.json()["image"], "cGluZw==")


class AuthCsrfTests(TestCase):
    def setUp(self):
        self.client = Client(enforce_csrf_checks=True)
        self.username = "alice"
        self.password = "S3curePass123!"
        self.email = "alice@example.com"
        User.objects.create_user(
            username=self.username,
            email=self.email,
            password=self.password,
        )

    def _get_csrf_token(self):
        response = self.client.get("/api/me/")
        self.assertEqual(response.status_code, 200)
        token = response.json().get("csrfToken")
        self.assertTrue(token)
        return token

    def test_login_requires_csrf_token(self):
        response = self.client.post(
            "/api/login/",
            data=json.dumps(
                {
                    "username": self.username,
                    "password": self.password,
                }
            ),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 403)

    def test_login_succeeds_with_csrf_token(self):
        token = self._get_csrf_token()
        response = self.client.post(
            "/api/login/",
            data=json.dumps(
                {
                    "username": self.username,
                    "password": self.password,
                }
            ),
            content_type="application/json",
            HTTP_X_CSRFTOKEN=token,
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["user"]["username"], self.username)

    def test_signup_requires_csrf_token(self):
        response = self.client.post(
            "/api/signup/",
            data=json.dumps(
                {
                    "username": "bob",
                    "email": "bob@example.com",
                    "password": "An0therStrongPass!",
                }
            ),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 403)

    def test_signup_rejects_weak_password(self):
        token = self._get_csrf_token()
        response = self.client.post(
            "/api/signup/",
            data=json.dumps(
                {
                    "username": "bob",
                    "email": "bob@example.com",
                    "password": "12345",
                }
            ),
            content_type="application/json",
            HTTP_X_CSRFTOKEN=token,
        )
        self.assertEqual(response.status_code, 400)
        payload = response.json()
        self.assertIn("error", payload)
        self.assertIn("password_errors", payload)
        self.assertGreater(len(payload["password_errors"]), 0)

    def test_logout_requires_csrf_token(self):
        login_token = self._get_csrf_token()
        login_response = self.client.post(
            "/api/login/",
            data=json.dumps(
                {
                    "username": self.username,
                    "password": self.password,
                }
            ),
            content_type="application/json",
            HTTP_X_CSRFTOKEN=login_token,
        )
        self.assertEqual(login_response.status_code, 200)

        logout_response = self.client.post(
            "/api/logout/",
            data=json.dumps({}),
            content_type="application/json",
        )
        self.assertEqual(logout_response.status_code, 403)

    def test_logout_succeeds_with_csrf_token(self):
        login_token = self._get_csrf_token()
        login_response = self.client.post(
            "/api/login/",
            data=json.dumps(
                {
                    "username": self.username,
                    "password": self.password,
                }
            ),
            content_type="application/json",
            HTTP_X_CSRFTOKEN=login_token,
        )
        self.assertEqual(login_response.status_code, 200)

        logout_token = self._get_csrf_token()
        logout_response = self.client.post(
            "/api/logout/",
            data=json.dumps({}),
            content_type="application/json",
            HTTP_X_CSRFTOKEN=logout_token,
        )
        self.assertEqual(logout_response.status_code, 200)


class EmailFlowSmokeTests(TestCase):
    def setUp(self):
        self.client = Client(enforce_csrf_checks=True)
        self.username = "mailer"
        self.password = "StrongMailerPass123!"
        self.email = "mailer@example.com"
        User.objects.create_user(
            username=self.username,
            email=self.email,
            password=self.password,
        )

    def _get_csrf_token(self):
        response = self.client.get("/api/me/")
        self.assertEqual(response.status_code, 200)
        token = response.json().get("csrfToken")
        self.assertTrue(token)
        return token

    def _login(self):
        token = self._get_csrf_token()
        response = self.client.post(
            "/api/login/",
            data=json.dumps(
                {
                    "username": self.username,
                    "password": self.password,
                }
            ),
            content_type="application/json",
            HTTP_X_CSRFTOKEN=token,
        )
        self.assertEqual(response.status_code, 200)

    def test_email_endpoints_require_authentication(self):
        start_response = self.client.get("/api/auth/google/start/")
        self.assertEqual(start_response.status_code, 403)

        send_response = self.client.post(
            "/api/send-email/",
            data=json.dumps({}),
            content_type="application/json",
        )
        self.assertEqual(send_response.status_code, 403)

    def test_authenticated_email_endpoints_smoke(self):
        self._login()

        list_response = self.client.get("/api/smtp/list/")
        self.assertEqual(list_response.status_code, 200)
        self.assertIn("configs", list_response.json())

        oauth_start_response = self.client.get("/api/auth/google/start/")
        self.assertEqual(oauth_start_response.status_code, 400)
        self.assertIn("error", oauth_start_response.json())

        disconnect_response = self.client.post(
            "/api/smtp/disconnect/",
            data=json.dumps({}),
            content_type="application/json",
            HTTP_X_CSRFTOKEN=self._get_csrf_token(),
        )
        self.assertEqual(disconnect_response.status_code, 400)
        self.assertIn("error", disconnect_response.json())


class ToolChatEndpointTests(TestCase):
    def setUp(self):
        self.client = Client(enforce_csrf_checks=True)

    def test_tool_chat_requires_message(self):
        response = self.client.post(
            "/api/tool-chat/",
            data=json.dumps({}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("error", response.json())

    def test_tool_chat_returns_502_when_bedrock_unavailable(self):
        response = self.client.post(
            "/api/tool-chat/",
            data=json.dumps({"message": "What does invoice tool do?"}),
            content_type="application/json",
        )
        self.assertIn(response.status_code, [200, 502])


class ToolChatContextSelectionTests(TestCase):
    def test_list_query_includes_all_related_tools(self):
        cards = [
            {
                "id": "image-compressor",
                "title": "Image Compressor",
                "description": "Compress images locally.",
                "detailedDescription": "Reduce image file size.",
                "path": "/image-compressor",
                "categoryId": "utilities",
            },
            {
                "id": "image-crop-tool",
                "title": "Image Crop Tool",
                "description": "Crop images locally.",
                "detailedDescription": "Crop and export in multiple formats.",
                "path": "/image-crop-tool",
                "categoryId": "utilities",
            },
            {
                "id": "invoice-generator",
                "title": "Invoice / Receipt Generator",
                "description": "Create invoices.",
                "detailedDescription": "Create professional invoice PDFs.",
                "path": "/invoice-generator",
                "categoryId": "business",
            },
            {
                "id": "text-to-qr",
                "title": "Text to QR Builder",
                "description": "Generate QR codes from text.",
                "detailedDescription": "Download the final image as PNG.",
                "path": "/qr-code-generator",
                "categoryId": "business",
            },
        ]
        category_map = {"utilities": "Utilities", "business": "Business"}

        context, _ = _build_context(
            cards=cards,
            category_map=category_map,
            query="what are the names of tools related to image",
            current_tool_id=None,
        )

        self.assertIn("Image Compressor", context)
        self.assertIn("Image Crop Tool", context)
        self.assertNotIn("Invoice / Receipt Generator", context)
        self.assertNotIn("Text to QR Builder", context)

    def test_list_all_tools_includes_every_tool(self):
        cards = [
            {
                "id": "image-compressor",
                "title": "Image Compressor",
                "description": "Compress images locally.",
                "detailedDescription": "Reduce image file size.",
                "path": "/image-compressor",
                "categoryId": "utilities",
            },
            {
                "id": "invoice-generator",
                "title": "Invoice / Receipt Generator",
                "description": "Create invoices.",
                "detailedDescription": "Create professional invoice PDFs.",
                "path": "/invoice-generator",
                "categoryId": "business",
            },
        ]
        category_map = {"utilities": "Utilities", "business": "Business"}

        context, _ = _build_context(
            cards=cards,
            category_map=category_map,
            query="list all tools",
            current_tool_id=None,
        )

        self.assertIn("Image Compressor", context)
        self.assertIn("Invoice / Receipt Generator", context)

    def test_offline_tools_query_includes_all_offline_enabled_tools(self):
        cards = [
            {
                "id": "image-compressor",
                "title": "Image Compressor",
                "description": "Compress images locally.",
                "detailedDescription": "Reduce image file size.",
                "path": "/image-compressor",
                "categoryId": "utilities",
                "offlineEnabled": True,
            },
            {
                "id": "json-formatter-validator",
                "title": "JSON Formatter + Validator",
                "description": "Validate and format JSON.",
                "detailedDescription": "Format, minify, and validate JSON text.",
                "path": "/json-formatter-validator",
                "categoryId": "developer",
                "offlineEnabled": True,
            },
            {
                "id": "bulk-email",
                "title": "Bulk Email Sender",
                "description": "Send personalized bulk emails.",
                "detailedDescription": "Connect Gmail and send campaigns.",
                "path": "/bulk-email",
                "categoryId": "communication",
                "offlineEnabled": False,
            },
            {
                "id": "api-forge",
                "title": "Torensa API Forge",
                "description": "Build and send API requests.",
                "detailedDescription": "Test APIs in the browser.",
                "path": "/api-request-builder",
                "categoryId": "developer",
                "offlineEnabled": False,
            },
        ]
        category_map = {
            "utilities": "Utilities",
            "developer": "Developer",
            "communication": "Communication",
        }

        context, _ = _build_context(
            cards=cards,
            category_map=category_map,
            query="which tools work offline?",
            current_tool_id=None,
        )

        self.assertIn("Image Compressor", context)
        self.assertIn("JSON Formatter + Validator", context)
        self.assertNotIn("Bulk Email Sender", context)
        self.assertNotIn("Torensa API Forge", context)


class ImageBackgroundRemoveTests(TestCase):
    def setUp(self):
        self.client = Client(enforce_csrf_checks=True)

    def _get_csrf_token(self):
        response = self.client.get("/api/me/")
        self.assertEqual(response.status_code, 200)
        token = response.json().get("csrfToken")
        self.assertTrue(token)
        return token

    def test_remove_background_requires_csrf_token(self):
        response = self.client.post("/api/remove-background/")
        self.assertEqual(response.status_code, 403)

    def test_remove_background_requires_image_file(self):
        token = self._get_csrf_token()
        response = self.client.post(
            "/api/remove-background/",
            data={},
            HTTP_X_CSRFTOKEN=token,
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("error", response.json())

    def test_remove_background_uses_the_preloaded_model(self):
        import io
        import sys
        import types
        from unittest import mock

        from django.core.files.uploadedfile import SimpleUploadedFile
        from PIL import Image

        from .views import image_bg_remove_views as bg

        buf = io.BytesIO()
        Image.new("RGBA", (8, 8), (255, 0, 0, 255)).save(buf, format="PNG")
        calls = {}

        def fake_new_session(name):
            calls["model"] = name
            return "session"

        def fake_remove(data, session=None):
            calls["session"] = session
            return buf.getvalue()

        fake = types.SimpleNamespace(new_session=fake_new_session, remove=fake_remove)
        token = self._get_csrf_token()
        with mock.patch.dict(sys.modules, {"rembg": fake}), mock.patch.object(bg, "_rembg_session", None):
            response = self.client.post(
                "/api/remove-background/",
                data={"image": SimpleUploadedFile("a.png", buf.getvalue(), content_type="image/png")},
                HTTP_X_CSRFTOKEN=token,
            )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Content-Type"], "image/webp")
        self.assertEqual(calls, {"model": "u2netp", "session": "session"})


class FestivalGreetingTemplateTests(TestCase):
    def test_festival_cards_render_at_full_resolution(self):
        import io

        from .views import festival_greeting_views as fg

        for effect in ("sparkles", "fireworks", "confetti"):
            gif = fg._render_gif(
                fg.TEMPLATE_DIR / "christmas.jpg", fg.DEFAULT_MESSAGES["christmas"][0], "Asha", effect, "top"
            )
            from PIL import Image

            self.assertEqual(Image.open(io.BytesIO(gif)).size, (1024, 1024))
            # A photo-style card with confetti makes about 1 MB; the server's cap
            # is MAX_GIF_BYTES (3.5 MB).
            self.assertLess(len(gif), 1_500_000, effect)

    def test_next_festival_is_listed_first(self):
        import datetime as dt

        from api.views.festival_greeting_views import FESTIVAL_TEMPLATES, _days_until

        def first_on(day):
            return sorted(FESTIVAL_TEMPLATES, key=lambda fid: _days_until(fid, day))[0]

        self.assertEqual(first_on(dt.date(2026, 12, 7)), "christmas")
        self.assertEqual(first_on(dt.date(2026, 12, 25)), "christmas")
        self.assertEqual(first_on(dt.date(2026, 12, 26)), "new-year")
        self.assertEqual(first_on(dt.date(2027, 10, 15)), "diwali")

    def test_options_list_the_new_festivals_with_labels(self):
        festivals = Client().get("/ai/festival-greeting/options/").json()["festivals"]
        labels = {f["id"]: f["label"] for f in festivals}
        self.assertEqual(labels, {"diwali": "Diwali", "christmas": "Christmas", "new-year": "New Year"})
        self.assertTrue(all(f["messages"] for f in festivals))

    def test_confetti_covers_the_whole_picture_and_loops_smoothly(self):
        import math

        from api.views.festival_greeting_views import CONFETTI_COUNT, _build_confetti

        pieces = _build_confetti(600, 600, CONFETTI_COUNT)
        self.assertTrue(any(p["y0"] < 150 for p in pieces), "no confetti in the top quarter")
        self.assertTrue(any(p["y0"] > 450 for p in pieces), "no confetti in the bottom quarter")

        def state(p, t):
            y = p["top"] + ((p["y0"] + p["speed"] * p["span"] * t - p["top"]) % p["span"])
            x = p["x"] + p["sway_amp"] * math.sin(p["sway_phase"] + t * math.tau)
            angle = (p["rot0"] + p["rot_speed"] * t * math.tau) % math.pi
            return (round(x, 2), round(y, 2) % round(p["span"], 2), round(angle, 2) % round(math.pi, 2))

        # The last frame leads straight back into the first one.
        self.assertEqual(sorted(state(p, 0) for p in pieces), sorted(state(p, 1) for p in pieces))

    def test_sparkles_and_fireworks_reach_the_top_of_the_picture(self):
        from api.views.festival_greeting_views import (
            FIREWORK_COUNT,
            SPARKLE_COUNT,
            _build_fireworks,
            _build_sparkles,
        )

        sparkles = _build_sparkles(600, 600, SPARKLE_COUNT)
        self.assertTrue(any(s["y"] < 150 for s in sparkles))
        self.assertTrue(any(s["y"] > 450 for s in sparkles))
        fireworks = _build_fireworks(600, 600, FIREWORK_COUNT)
        self.assertTrue(any(fw["cy"] < 240 for fw in fireworks))
        self.assertTrue(any(fw["cy"] >= 240 for fw in fireworks))

    def _photo(self, size, fmt="JPEG"):
        import io

        from django.core.files.uploadedfile import SimpleUploadedFile
        from PIL import Image

        buf = io.BytesIO()
        Image.new("RGB", size, (40, 120, 200)).save(buf, format=fmt)
        return SimpleUploadedFile(f"photo.{fmt.lower()}", buf.getvalue(), content_type=f"image/{fmt.lower()}")

    def _gif_size(self, response):
        import base64
        import io

        from PIL import Image

        return Image.open(io.BytesIO(base64.b64decode(response.json()["image"]))).size

    def test_greeting_on_your_own_photo(self):
        # A wide photo is cropped to a square; the text can go at the bottom.
        response = Client().post(
            "/ai/festival-greeting/",
            data={
                "festival": "christmas",
                "message": "Merry Christmas!",
                "effect": "sparkles",
                "text_position": "bottom",
                "image": self._photo((1200, 800)),
            },
        )
        self.assertEqual(response.status_code, 200, response.content[:200])
        self.assertEqual(self._gif_size(response), (800, 800))

    def test_tall_photo_is_cropped_to_portrait(self):
        response = Client().post(
            "/ai/festival-greeting/",
            data={"festival": "new-year", "message": "Happy New Year!", "image": self._photo((800, 1600), "PNG")},
        )
        self.assertEqual(response.status_code, 200, response.content[:200])
        self.assertEqual(self._gif_size(response), (800, 1000))

    def test_upload_that_is_not_a_photo_is_refused(self):
        from django.core.files.uploadedfile import SimpleUploadedFile

        response = Client().post(
            "/ai/festival-greeting/",
            data={
                "festival": "christmas",
                "message": "Merry Christmas!",
                "image": SimpleUploadedFile("notes.txt", b"not an image", content_type="text/plain"),
            },
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("JPG, PNG or WebP", response.json()["error"])

    def test_gif_frames_store_only_what_moved_and_decode_exactly(self):
        import io

        import numpy as np
        from PIL import Image, ImageDraw

        from api.views.festival_greeting_views import _encode_gif

        rng = np.random.default_rng(5)
        background = Image.fromarray(rng.integers(0, 255, (120, 160, 3), dtype=np.uint8))
        frames = []
        for i in range(4):
            frame = background.copy()
            ImageDraw.Draw(frame).rectangle([10 + i * 20, 10, 20 + i * 20, 20], fill=(255, 0, 0))
            frames.append(frame)
        gif = Image.open(io.BytesIO(_encode_gif(frames, 255)))
        palette_image = frames[2].quantize(colors=255, method=Image.Quantize.MEDIANCUT)
        for i, frame in enumerate(frames):
            gif.seek(i)
            expected = np.asarray(frame.quantize(palette=palette_image, dither=Image.Dither.NONE).convert("RGB"))
            self.assertTrue(np.array_equal(np.asarray(gif.convert("RGB")), expected), f"frame {i} differs")

    def test_detailed_portrait_photo_makes_a_small_gif(self):
        # A busy camera photo used to give a 4 MB+ GIF and a server error.
        import io

        import numpy as np
        from django.core.files.uploadedfile import SimpleUploadedFile
        from PIL import Image

        noise = np.random.default_rng(9).integers(0, 255, (1200, 900, 3), dtype=np.uint8)
        buf = io.BytesIO()
        Image.fromarray(noise).save(buf, format="JPEG", quality=90)
        response = Client().post(
            "/ai/festival-greeting/",
            data={
                "festival": "christmas",
                "message": "Merry Christmas! Wishing you a season full of warmth, joy and good company.",
                "recipient": "Raj",
                "effect": "confetti",
                "image": SimpleUploadedFile("photo.jpg", buf.getvalue(), content_type="image/jpeg"),
            },
        )
        self.assertEqual(response.status_code, 200, response.content[:200])
        self.assertEqual(self._gif_size(response), (800, 1000))
        self.assertLess(len(response.content), 2_500_000)

    def test_new_year_greeting_renders(self):
        response = Client().post(
            "/ai/festival-greeting/",
            data=json.dumps({"festival": "new-year", "message": "Happy New Year!", "effect": "confetti"}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()["image"])


class ScamDetectorRegionTests(TestCase):
    def _post(self, payload, model_output):
        from io import BytesIO
        from unittest import mock

        reply = {"content": [{"text": json.dumps(model_output)}]}
        fake_response = {"body": BytesIO(json.dumps(reply).encode())}
        with mock.patch("boto3.client"), mock.patch(
            "api.views.scam_detector_views.invoke_claude", return_value=fake_response
        ) as invoke:
            response = Client().post(
                "/ai/scam-detector/",
                data=json.dumps(payload),
                content_type="application/json",
            )
        system_prompt = json.loads(invoke.call_args.args[2])["system"] if invoke.called else ""
        return response, system_prompt

    def test_nz_request_uses_nz_prompt_and_returns_channel_and_org(self):
        response, system_prompt = self._post(
            {"text": "NZTA: unpaid toll, pay now at nzta-toll.help", "region": "nz"},
            {
                "scam_score": 92,
                "verdict": "scam",
                "confidence": "high",
                "channel": "text",
                "impersonated_org": "nzta",
                "features": [{"name": "toll_or_fine_phishing", "intensity": 90, "evidence": "unpaid toll"}],
                "reasoning": "Fake toll link.",
                "recommended_response": "Do not click the link.",
            },
        )
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["region"], "nz")
        self.assertEqual(body["channel"], "text")
        self.assertEqual(body["impersonated_org"], "nzta")
        self.assertEqual(body["verdict"], "scam")
        self.assertIn("New Zealand", system_prompt)

    def test_nz_fields_outside_the_allowed_values_are_replaced(self):
        response, _ = self._post(
            {"text": "Hi Mum, my phone broke", "region": "NZ"},
            {"scam_score": 70, "channel": "carrier pigeon", "impersonated_org": "Some Bank Ltd"},
        )
        body = response.json()
        self.assertEqual(body["channel"], "unknown")
        self.assertEqual(body["impersonated_org"], "none")
        self.assertEqual(body["verdict"], "likely_scam")

    def test_request_without_region_keeps_the_original_detector(self):
        response, system_prompt = self._post(
            {"text": "This is the IRS, pay now"},
            {"scam_score": 85, "verdict": "scam", "channel": "call", "impersonated_org": "ird"},
        )
        body = response.json()
        self.assertEqual(response.status_code, 200)
        self.assertNotIn("region", body)
        self.assertNotIn("channel", body)
        self.assertNotIn("impersonated_org", body)
        self.assertIn("scam-call analyst", system_prompt)


class ScamTrendsSnapshotTests(TestCase):
    def setUp(self):
        from django.core.cache import cache

        cache.clear()

    def _result(self, name):
        return {
            "trends": [{"rank": 1, "pattern_name": name}],
            "sources_considered": 9,
            "last_updated": "2026-12-07T00:00:00+00:00",
        }

    def _store(self, hours_old, name="Stored trend"):
        from datetime import timedelta

        from django.utils import timezone

        from api.models import ScamTrendSnapshot

        snapshot = ScamTrendSnapshot.objects.create(edition="global", data=self._result(name))
        ScamTrendSnapshot.objects.filter(pk=snapshot.pk).update(
            created_at=timezone.now() - timedelta(hours=hours_old)
        )

    def _call(self, body=None, build_result=None, build_error=None):
        import os
        from unittest import mock

        from django.core.cache import cache

        cache.clear()
        build_kwargs = {"side_effect": build_error} if build_error else {"return_value": build_result}
        with mock.patch.dict(os.environ, {"TAVILY_API_KEY": "test-key"}), mock.patch(
            "api.views.scam_trends_views._build_trends", **build_kwargs
        ) as build:
            response = Client().post(
                "/ai/scam-trends/", data=json.dumps(body or {}), content_type="application/json"
            )
        return response, build

    def test_recent_run_is_served_without_building(self):
        self._store(hours_old=2)
        response, build = self._call()
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()["cached"])
        self.assertEqual(response.json()["trends"][0]["pattern_name"], "Stored trend")
        build.assert_not_called()

    def test_first_request_builds_and_stores_a_run(self):
        from api.models import ScamTrendSnapshot

        response, build = self._call(build_result=self._result("Fresh trend"))
        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.json()["cached"])
        build.assert_called_once()
        self.assertEqual(ScamTrendSnapshot.objects.count(), 1)

        response, build = self._call()
        self.assertTrue(response.json()["cached"])
        self.assertEqual(response.json()["trends"][0]["pattern_name"], "Fresh trend")
        build.assert_not_called()

    def test_stale_visit_serves_last_run_and_starts_background_rebuild(self):
        import os
        from unittest import mock

        self._store(hours_old=13)
        with mock.patch.dict(os.environ, {"AWS_LAMBDA_FUNCTION_NAME": "torensa-test"}), mock.patch(
            "boto3.client"
        ) as client:
            response, build = self._call(build_result=self._result("New trend"))
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()["refreshing"])
        self.assertEqual(response.json()["trends"][0]["pattern_name"], "Stored trend")
        build.assert_not_called()
        kwargs = client.return_value.invoke.call_args.kwargs
        self.assertEqual(kwargs["InvocationType"], "Event")
        self.assertEqual(json.loads(kwargs["Payload"])["torensa_task"], "refresh_scam_trends")

    def test_stale_visit_rebuilds_inline_when_background_start_fails(self):
        import os
        from unittest import mock

        self._store(hours_old=13)
        with mock.patch.dict(os.environ, {"AWS_LAMBDA_FUNCTION_NAME": "torensa-test"}), mock.patch(
            "boto3.client"
        ) as client:
            client.return_value.invoke.side_effect = Exception("AccessDenied")
            response, build = self._call(build_result=self._result("New trend"))
        build.assert_called_once()
        self.assertEqual(response.json()["trends"][0]["pattern_name"], "New trend")

    def test_refresh_button_only_rebuilds_an_old_run(self):
        self._store(hours_old=1)
        response, build = self._call({"refresh": True}, build_result=self._result("New trend"))
        build.assert_not_called()
        self.assertEqual(response.json()["trends"][0]["pattern_name"], "Stored trend")

        self._store(hours_old=7, name="Old trend")
        from api.models import ScamTrendSnapshot

        ScamTrendSnapshot.objects.exclude(data__trends__0__pattern_name="Old trend").delete()
        response, build = self._call({"refresh": True}, build_result=self._result("New trend"))
        build.assert_called_once()
        self.assertEqual(response.json()["trends"][0]["pattern_name"], "New trend")

    def test_run_without_trends_keeps_the_stored_one(self):
        from api.models import ScamTrendSnapshot

        self._store(hours_old=13)
        response, build = self._call(build_result={"trends": [], "sources_considered": 0})
        build.assert_called_once()
        self.assertTrue(response.json()["cached"])
        self.assertEqual(response.json()["trends"][0]["pattern_name"], "Stored trend")
        self.assertEqual(ScamTrendSnapshot.objects.count(), 1)

    def test_failed_build_falls_back_to_the_stored_run(self):
        self._store(hours_old=13)
        response, _ = self._call(build_error=RuntimeError("search provider down"))
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["trends"][0]["pattern_name"], "Stored trend")


class ScamTrendEditionAndWeekTests(TestCase):
    def setUp(self):
        from django.core.cache import cache

        cache.clear()

    def _result(self, name, edition="global"):
        return {
            "edition": edition,
            "trends": [
                {
                    "rank": 1,
                    "pattern_name": name,
                    "channel": "sms",
                    "lure": "A text about a parcel",
                    "payload": "Card details",
                    "victim_profile": "Anyone expecting a delivery",
                    "severity": 60,
                    "score": 1.23,
                    "scoring_breakdown": {"source_count": 2},
                    "sources": [
                        {
                            "title": "Police warn of parcel texts",
                            "url": "https://www.police.govt.nz/news/parcel",
                            "published": "2026-11-26",
                            "source_type": "government",
                        }
                    ],
                }
            ],
            "sources_considered": 9,
            "last_updated": "2026-11-29T00:00:00+00:00",
            "method": {"retrieve": "test"},
        }

    def _store_at(self, when, name, edition="global"):
        from api.models import ScamTrendSnapshot

        snapshot = ScamTrendSnapshot.objects.create(edition=edition, data=self._result(name, edition))
        ScamTrendSnapshot.objects.filter(pk=snapshot.pk).update(created_at=when)
        return snapshot.pk

    def _post(self, body, build_result):
        from unittest import mock

        with mock.patch.dict(os.environ, {"TAVILY_API_KEY": "test-key"}), mock.patch(
            "api.views.scam_trends_views._build_trends", return_value=build_result
        ) as build:
            response = Client().post(
                "/ai/scam-trends/", data=json.dumps(body), content_type="application/json"
            )
        return response, build

    def test_week_starts_on_monday_new_zealand_time(self):
        from datetime import date, datetime, timezone

        from api.views.scam_trends_views import week_start_for

        # Sunday 23:59 at UTC+12 is still the week of Monday 30 November.
        self.assertEqual(week_start_for(datetime(2026, 12, 6, 11, 59, tzinfo=timezone.utc)), date(2026, 11, 30))
        # Half past midnight on Monday 7 December at UTC+12 starts a new week.
        self.assertEqual(week_start_for(datetime(2026, 12, 6, 12, 30, tzinfo=timezone.utc)), date(2026, 12, 7))

    def test_nz_edition_is_built_and_stored_on_its_own(self):
        from api.models import ScamTrendSnapshot

        response, build = self._post({"edition": "nz"}, self._result("NZ trend", "nz"))
        self.assertEqual(response.status_code, 200)
        self.assertEqual(build.call_args.args[3], "nz")
        self.assertEqual(ScamTrendSnapshot.objects.filter(edition="nz").count(), 1)
        self.assertEqual(ScamTrendSnapshot.objects.filter(edition="global").count(), 0)

        # The global tracker does not serve the New Zealand run.
        response, build = self._post({}, self._result("Global trend"))
        build.assert_called_once()
        self.assertEqual(response.json()["trends"][0]["pattern_name"], "Global trend")

        # A GET with ?edition=nz serves the stored New Zealand run.
        with self.settings():
            response = Client().get("/ai/scam-trends/?edition=nz")
        self.assertEqual(response.json()["trends"][0]["pattern_name"], "NZ trend")
        self.assertTrue(response.json()["cached"])

    def test_unknown_edition_is_rejected(self):
        response, build = self._post({"edition": "mars"}, self._result("x"))
        self.assertEqual(response.status_code, 400)
        build.assert_not_called()
        self.assertEqual(Client().get("/ai/scam-trends/weeks/?edition=mars").status_code, 400)

    def test_finished_weeks_use_their_last_run(self):
        from datetime import datetime, timedelta, timezone

        now = datetime.now(timezone.utc)
        from api.views.scam_trends_views import week_start_for, WEEK_TZ

        this_monday = week_start_for(now)
        last_monday = this_monday - timedelta(days=7)
        two_back = this_monday - timedelta(days=14)

        def at(monday, days, hours):
            return datetime(monday.year, monday.month, monday.day, tzinfo=WEEK_TZ) + timedelta(days=days, hours=hours)

        self._store_at(at(two_back, 2, 9), "Early in week two back")
        self._store_at(at(two_back, 6, 20), "Last of week two back")
        self._store_at(at(last_monday, 3, 9), "Last of last week")
        self._store_at(now - timedelta(minutes=5), "This week, not finished")
        self._store_at(at(last_monday, 3, 9), "New Zealand only", edition="nz")

        response = Client().get("/ai/scam-trends/weeks/")
        self.assertEqual(response.status_code, 200)
        weeks = response.json()["weeks"]
        self.assertEqual([w["week"] for w in weeks], [last_monday.isoformat(), two_back.isoformat()])
        self.assertEqual(weeks[0]["top"][0]["pattern_name"], "Last of last week")
        self.assertEqual(weeks[1]["top"][0]["pattern_name"], "Last of week two back")
        self.assertEqual(weeks[0]["week_end"], (last_monday + timedelta(days=6)).isoformat())

        week = Client().get(f"/ai/scam-trends/weeks/{two_back.isoformat()}/").json()
        self.assertEqual(week["trends"][0]["pattern_name"], "Last of week two back")
        self.assertEqual(week["trends"][0]["sources"][0]["url"], "https://www.police.govt.nz/news/parcel")
        self.assertNotIn("score", week["trends"][0])
        self.assertNotIn("scoring_breakdown", week["trends"][0])
        self.assertIsNone(week["previous"])
        self.assertEqual(week["next"], last_monday.isoformat())

        nz = Client().get(f"/ai/scam-trends/weeks/{last_monday.isoformat()}/?edition=nz").json()
        self.assertEqual(nz["trends"][0]["pattern_name"], "New Zealand only")
        self.assertIsNone(nz["previous"])
        self.assertIsNone(nz["next"])

        # The current week, a day that is not a Monday and a week without a
        # run have no page.
        for bad in [this_monday.isoformat(), (last_monday + timedelta(days=1)).isoformat(), "2020-01-06", "nope"]:
            self.assertEqual(Client().get(f"/ai/scam-trends/weeks/{bad}/").status_code, 404, bad)

    def test_cleanup_keeps_the_last_run_of_each_week(self):
        from datetime import datetime, timedelta, timezone

        from api.models import ScamTrendSnapshot
        from api.views.scam_trends_views import week_start_for, WEEK_TZ

        old_monday = week_start_for(datetime.now(timezone.utc)) - timedelta(days=7 * 20)
        start = datetime(old_monday.year, old_monday.month, old_monday.day, tzinfo=WEEK_TZ)
        early = self._store_at(start + timedelta(days=1), "Early")
        last = self._store_at(start + timedelta(days=5), "Last of an old week")

        self._post({"refresh": True}, self._result("Fresh"))
        remaining = set(ScamTrendSnapshot.objects.values_list("pk", flat=True))
        self.assertIn(last, remaining)
        self.assertNotIn(early, remaining)
        self.assertEqual(len(remaining), 2)

    def test_sources_are_classified_for_new_zealand(self):
        from api.views.scam_trends_views import _classify_source

        self.assertEqual(_classify_source("https://www.police.govt.nz/news/release/x"), "government")
        self.assertEqual(_classify_source("https://netsafe.org.nz/scams/x"), "government")
        self.assertEqual(_classify_source("https://www.rnz.co.nz/news/national/x"), "news")
        self.assertEqual(_classify_source("https://www.nzherald.co.nz/business/x"), "news")

    def test_nz_search_is_limited_to_new_zealand_sites(self):
        from unittest import mock

        from api.views.scam_trends_views import EDITIONS, _tavily_search

        response = mock.MagicMock()
        response.__enter__.return_value.read.return_value = b'{"results": []}'
        with mock.patch("urllib.request.urlopen", return_value=response) as urlopen:
            _tavily_search("key", "scam warning", include_domains=EDITIONS["nz"]["include_domains"])
            _tavily_search("key", "scam warning")
        nz_body = json.loads(urlopen.call_args_list[0].args[0].data)
        global_body = json.loads(urlopen.call_args_list[1].args[0].data)
        self.assertIn("rnz.co.nz", nz_body["include_domains"])
        self.assertIn("netsafe.org.nz", nz_body["include_domains"])
        self.assertNotIn("include_domains", global_body)


class SupabaseRowLevelSecurityTests(TestCase):
    """Supabase serves every public table over its Data API unless RLS is on."""

    def test_every_owned_public_table_has_rls_after_migrate(self):
        from django.db import connection

        if connection.vendor != "postgresql":
            self.skipTest("Row level security only exists on PostgreSQL.")
        with connection.cursor() as cursor:
            cursor.execute(
                """
                SELECT c.relname FROM pg_class c
                JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
                  AND pg_get_userbyid(c.relowner) = current_user
                  AND NOT c.relrowsecurity
                """
            )
            self.assertEqual(cursor.fetchall(), [])

    def test_does_nothing_on_other_databases(self):
        from unittest import mock

        from .db_security import enable_rls_on_public_tables

        fake = mock.MagicMock(vendor="sqlite")
        with mock.patch("api.db_security.connections", {"default": fake}):
            self.assertEqual(enable_rls_on_public_tables(), [])
        fake.cursor.assert_not_called()


class StudyNotesApiTests(TestCase):
    def setUp(self):
        self.client = Client(enforce_csrf_checks=True)
        self.user = User.objects.create_user(username="learner", password="StrongPass123!")
        self.other = User.objects.create_user(username="someone-else", password="StrongPass123!")
        self.client.force_login(self.user)
        self.token = self.client.get("/api/me/").json()["csrfToken"]

    def _send(self, method, url, data=None):
        return getattr(self.client, method)(
            url,
            data=json.dumps(data if data is not None else {}),
            content_type="application/json",
            HTTP_X_CSRFTOKEN=self.token,
        )

    def test_signed_out_visitors_are_refused(self):
        anonymous = Client()
        self.assertIn(anonymous.get("/api/study-notes/groups/").status_code, (401, 403))

    def test_groups_and_notes_full_flow(self):
        group = self._send("post", "/api/study-notes/groups/", {"name": "  Spring   Boot "})
        self.assertEqual(group.status_code, 201)
        group_id = group.json()["id"]
        self.assertEqual(group.json()["name"], "Spring Boot")

        # Names are unique per user, ignoring case.
        self.assertEqual(self._send("post", "/api/study-notes/groups/", {"name": "spring boot"}).status_code, 400)

        note = self._send(
            "post",
            f"/api/study-notes/groups/{group_id}/notes/",
            {"title": "What is @Transactional?", "body": "Wraps a method in a transaction.\n\n```java\n@Transactional\nvoid save() {}\n```"},
        )
        self.assertEqual(note.status_code, 201)
        note_id = note.json()["id"]

        edited = self._send("patch", f"/api/study-notes/notes/{note_id}/", {"body": "Rolls back on runtime exceptions."})
        self.assertEqual(edited.status_code, 200)
        self.assertEqual(edited.json()["title"], "What is @Transactional?")
        self.assertEqual(edited.json()["body"], "Rolls back on runtime exceptions.")

        java = self._send("post", "/api/study-notes/groups/", {"name": "Java"}).json()["id"]
        moved = self._send("patch", f"/api/study-notes/notes/{note_id}/", {"groupId": java})
        self.assertEqual(moved.status_code, 200)
        renamed = self._send("patch", f"/api/study-notes/groups/{group_id}/", {"name": "Spring"})
        self.assertEqual(renamed.json()["name"], "Spring")

        listing = self.client.get("/api/study-notes/groups/").json()
        self.assertEqual([g["name"] for g in listing], ["Spring", "Java"])
        self.assertEqual(listing[0]["notes"], [])
        self.assertEqual(listing[1]["notes"][0]["title"], "What is @Transactional?")

        # Another user sees nothing and cannot touch these.
        self.client.logout()
        self.client.force_login(self.other)
        self.token = self.client.get("/api/me/").json()["csrfToken"]
        self.assertEqual(self.client.get("/api/study-notes/groups/").json(), [])
        self.assertEqual(self._send("patch", f"/api/study-notes/notes/{note_id}/", {"title": "x"}).status_code, 404)
        self.assertEqual(self._send("delete", f"/api/study-notes/groups/{java}/").status_code, 404)
        self.assertEqual(self._send("post", f"/api/study-notes/groups/{java}/notes/", {"title": "x"}).status_code, 404)

        # Deleting a group deletes its notes.
        self.client.logout()
        self.client.force_login(self.user)
        self.token = self.client.get("/api/me/").json()["csrfToken"]
        self.assertEqual(self._send("delete", f"/api/study-notes/groups/{java}/").status_code, 200)
        self.assertFalse(StudyNote.objects.filter(id=note_id).exists())

    def test_validation(self):
        group_id = self._send("post", "/api/study-notes/groups/", {"name": "Java"}).json()["id"]
        url = f"/api/study-notes/groups/{group_id}/notes/"
        self.assertEqual(self._send("post", "/api/study-notes/groups/", {"name": "   "}).status_code, 400)
        self.assertEqual(self._send("post", "/api/study-notes/groups/", {"name": "x" * 101}).status_code, 400)
        self.assertEqual(self._send("post", url, {"title": ""}).status_code, 400)
        self.assertEqual(self._send("post", url, {"title": "x" * 201}).status_code, 400)
        self.assertEqual(self._send("post", url, {"title": "ok", "body": "x" * 20001}).status_code, 400)
        self.assertEqual(self._send("post", url, {"title": "ok", "body": 5}).status_code, 400)
        note_id = self._send("post", url, {"title": "Topic only"}).json()["id"]
        self.assertEqual(self._send("patch", f"/api/study-notes/notes/{note_id}/", {}).status_code, 400)

    def test_import_merges_by_group_name_and_skips_duplicates(self):
        existing = StudyGroup.objects.create(user=self.user, name="Java")
        StudyNote.objects.create(group=existing, title="What is a record?", body="An immutable data class.")
        payload = {
            "groups": [
                {"name": "java", "notes": [
                    {"title": "What is a record?", "body": "An immutable data class."},
                    {"title": "What is a sealed class?", "body": "Limits which classes may extend it."},
                ]},
                {"name": "Spring Boot", "notes": [{"title": "What does @SpringBootApplication do?", "body": ""}]},
            ]
        }
        first = self._send("post", "/api/study-notes/import/", payload)
        self.assertEqual(first.status_code, 200)
        self.assertEqual((first.json()["addedGroups"], first.json()["addedNotes"]), (1, 2))
        again = self._send("post", "/api/study-notes/import/", payload).json()
        self.assertEqual((again["addedGroups"], again["addedNotes"]), (0, 0))
        self.assertEqual(StudyNote.objects.filter(group__user=self.user).count(), 4 - 1)

        # A bad note anywhere rejects the whole import.
        bad = {"groups": [{"name": "SQL", "notes": [{"title": "ok"}, {"title": ""}]}]}
        self.assertEqual(self._send("post", "/api/study-notes/import/", bad).status_code, 400)
        self.assertFalse(StudyGroup.objects.filter(user=self.user, name="SQL").exists())

    def test_favourites(self):
        group = self._send("post", "/api/study-notes/groups/", {"name": "Java"}).json()
        note = self._send("post", f"/api/study-notes/groups/{group['id']}/notes/", {"title": "JVM", "body": "Runs bytecode."}).json()
        self.assertIs(note["favourite"], False)
        before = StudyNote.objects.get(id=note["id"]).updated_at

        starred = self._send("patch", f"/api/study-notes/notes/{note['id']}/", {"favourite": True})
        self.assertEqual(starred.status_code, 200)
        self.assertIs(starred.json()["favourite"], True)
        self.assertTrue(StudyNote.objects.get(id=note["id"]).favourite)
        self.assertEqual(StudyNote.objects.get(id=note["id"]).updated_at, before)  # starring is not an edit
        listed = self.client.get("/api/study-notes/groups/").json()[0]["notes"][0]
        self.assertIs(listed["favourite"], True)

        self.assertEqual(self._send("patch", f"/api/study-notes/notes/{note['id']}/", {"favourite": "yes"}).status_code, 400)
        self.assertIs(self._send("patch", f"/api/study-notes/notes/{note['id']}/", {"favourite": False}).json()["favourite"], False)

        # Another user cannot star someone else's topic.
        self.client.logout()
        self.client.force_login(self.other)
        self.token = self.client.get("/api/me/").json()["csrfToken"]
        self.assertEqual(self._send("patch", f"/api/study-notes/notes/{note['id']}/", {"favourite": True}).status_code, 404)

    def test_import_keeps_stars(self):
        existing = StudyGroup.objects.create(user=self.user, name="Java")
        StudyNote.objects.create(group=existing, title="JVM", body="Runs bytecode.")
        payload = {"groups": [{"name": "Java", "notes": [
            {"title": "JVM", "body": "Runs bytecode.", "favourite": True},
            {"title": "JIT", "body": "Compiles hot code.", "favourite": True},
            {"title": "GC", "body": "Frees memory."},
        ]}]}
        result = self._send("post", "/api/study-notes/import/", payload).json()
        self.assertEqual(result["addedNotes"], 2)
        stars = dict(StudyNote.objects.filter(group__user=self.user).values_list("title", "favourite"))
        self.assertEqual(stars, {"JVM": True, "JIT": True, "GC": False})
        bad = {"groups": [{"name": "Java", "notes": [{"title": "X", "favourite": 1}]}]}
        self.assertEqual(self._send("post", "/api/study-notes/import/", bad).status_code, 400)


class SongQuotaTests(TestCase):
    def _post(self):
        from django.core.files.uploadedfile import SimpleUploadedFile

        return Client().post(
            "/api/song-identify/",
            {"audio": SimpleUploadedFile("clip.wav", b"RIFFxxxx", content_type="audio/wav")},
        )

    def _reply(self, status_code, remaining, body=None):
        from unittest import mock

        return mock.Mock(
            status_code=status_code,
            text="{}",
            json=mock.Mock(return_value=body or {}),
            headers={
                "x-ratelimit-requests-limit": "500",
                "x-ratelimit-requests-remaining": str(remaining),
                "x-ratelimit-requests-reset": "86400",
            },
        )

    def test_reports_remaining_checks_and_stops_when_used_up(self):
        from unittest import mock

        self.assertEqual(Client().get("/api/song-identify/quota/").json(), {"quota": None})
        with mock.patch("api.views.song_identify_views.RAPIDAPI_KEY", "k"), mock.patch(
            "api.views.song_identify_views.requests.post", return_value=self._reply(200, 41)
        ):
            response = self._post()
        self.assertEqual(response.json()["quota"]["remaining"], 41)
        self.assertEqual(response.json()["quota"]["limit"], 500)
        self.assertEqual(Client().get("/api/song-identify/quota/").json()["quota"]["remaining"], 41)

        with mock.patch("api.views.song_identify_views.RAPIDAPI_KEY", "k"), mock.patch(
            "api.views.song_identify_views.requests.post", return_value=self._reply(429, 0)
        ):
            used_up = self._post()
        self.assertEqual(used_up.status_code, 429)
        self.assertEqual(used_up.json()["code"], "quota_used_up")
        self.assertTrue(used_up.json()["quota"]["resetAt"])

        # Until the reset, RapidAPI isn't called at all.
        with mock.patch("api.views.song_identify_views.RAPIDAPI_KEY", "k"), mock.patch(
            "api.views.song_identify_views.requests.post"
        ) as call:
            again = self._post()
        self.assertEqual(again.status_code, 429)
        call.assert_not_called()


class CloudflareToolTests(TestCase):
    env = {"CLOUDFLARE_ACCOUNT_ID": "acc", "CLOUDFLARE_API_TOKEN": "tok"}

    def _reply(self, result):
        from unittest import mock

        reply = mock.MagicMock()
        reply.__enter__.return_value.read.return_value = json.dumps({"success": True, "result": result}).encode()
        return reply

    def _post(self, url, body):
        return Client().post(url, data=json.dumps(body), content_type="application/json")

    def test_subtitles_offset_segments(self):
        import base64
        from unittest import mock

        result = {"text": "hi there", "segments": [{"start": 0.5, "end": 2.0, "text": " hi there "}, {"start": 2, "end": 3, "text": " "}],
                  "transcription_info": {"language": "en"}}
        with mock.patch.dict("os.environ", self.env), mock.patch("urllib.request.urlopen", return_value=self._reply(result)) as call:
            r = self._post("/ai/subtitles/", {"audio": base64.b64encode(b"RIFF....").decode(), "offset": 30, "language": "en"})
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["segments"], [{"start": 30.5, "end": 32.0, "text": "hi there", "words": []}])
        sent = json.loads(call.call_args.args[0].data)
        self.assertEqual(sent["task"], "transcribe")
        self.assertIn("whisper", call.call_args.args[0].full_url)

    def test_translate_routes_indic_and_other(self):
        from unittest import mock

        with mock.patch.dict("os.environ", self.env), mock.patch(
            "urllib.request.urlopen", return_value=self._reply({"translations": ["നമസ്കാരം"]})
        ) as call:
            r = self._post("/ai/translate/", {"text": "Hello", "source": "en", "target": "ml"})
        self.assertEqual(r.json()["translation"], "നമസ്കാരം")
        self.assertEqual(json.loads(call.call_args.args[0].data)["target_language"], "mal_Mlym")

        with mock.patch.dict("os.environ", self.env), mock.patch(
            "urllib.request.urlopen", return_value=self._reply({"translated_text": "Bonjour"})
        ) as call:
            r = self._post("/ai/translate/", {"text": "Hello\n\nWorld", "source": "en", "target": "fr"})
        self.assertEqual(r.json()["translation"], "Bonjour\n\nBonjour")
        self.assertIn("m2m100", call.call_args.args[0].full_url)
        self.assertEqual(self._post("/ai/translate/", {"text": "x", "source": "fr", "target": "sat"}).status_code, 400)

    def test_describe_image_and_quota_message(self):
        import io
        import urllib.error
        from unittest import mock

        image = "data:image/jpeg;base64,/9j/AAAA"
        with mock.patch.dict("os.environ", self.env), mock.patch(
            "urllib.request.urlopen", return_value=self._reply({"caption": "A dog on a beach."})
        ):
            r = self._post("/ai/describe-image/", {"image": image})
        self.assertEqual(r.json()["text"], "A dog on a beach.")

        # Moondream gives nothing back: the Llama vision model answers instead.
        with mock.patch.dict("os.environ", self.env), mock.patch(
            "urllib.request.urlopen", side_effect=[self._reply({}), self._reply({"response": "A cake."})]
        ) as call, self.assertLogs("api.views.cloudflare_ai_views", level="WARNING"):
            r = self._post("/ai/describe-image/", {"image": image, "length": "short"})
        self.assertEqual(r.json()["text"], "A cake.")
        self.assertIn("llama-4-scout", call.call_args.args[0].full_url)

        quota = urllib.error.HTTPError("u", 429, "x", {}, io.BytesIO(b"{}"))
        with mock.patch.dict("os.environ", self.env), mock.patch("urllib.request.urlopen", side_effect=quota), self.assertLogs(
            "api.views.cloudflare_ai_views", level="WARNING"
        ):
            r = self._post("/ai/describe-image/", {"image": image, "mode": "question", "question": "What breed?"})
        self.assertEqual(r.status_code, 429)
        self.assertIn("tomorrow", r.json()["error"])


class WebsiteCheckTests(TestCase):
    """Website Legitimacy Checker: parsing, SSRF guard and verdicts (network mocked)."""

    def test_normalise_url(self):
        from .views import website_check_views as w

        self.assertEqual(w.normalise_url("example.com"), "https://example.com")
        self.assertIsNone(w.normalise_url("not a url"))
        self.assertIsNone(w.normalise_url("ftp://example.com"))
        self.assertIsNone(w.normalise_url("localhost"))

    def test_private_addresses_are_blocked(self):
        from .views import website_check_views as w

        with self.assertRaises(PermissionError):
            w._resolve_public("127.0.0.1", 80)
        with self.assertRaises(PermissionError):
            w._resolve_public("169.254.169.254", 80)

    def test_parse_nz_whois(self):
        from .views import website_check_views as w

        text = "domain_name: example.co.nz\nregistrar_name: Example Registrar Ltd\ndomain_datecreated: 2003-05-01T10:00:00+12:00\ndomain_datebilleduntil: 2027-05-01T10:00:00+12:00\n"
        parsed = w.parse_whois(text)
        self.assertEqual(parsed["registrar"], "Example Registrar Ltd")
        self.assertEqual(parsed["created"].year, 2003)
        self.assertEqual(parsed["expires"].year, 2027)

    def _post(self, url, reg_age):
        from unittest import mock
        from rest_framework.test import APIClient
        from .views import website_check_views as w

        w._rate.clear()
        reg = {"found": True, "ageDays": reg_age, "created": "2026-12-20", "registrar": "X"}
        with mock.patch.object(w, "domain_info", return_value=reg), \
                mock.patch.object(w, "dns_info", return_value={"a": [], "ns": [], "mx": ["10 mx.example."], "spf": "v=spf1 -all", "dmarc": "v=DMARC1; p=reject"}), \
                mock.patch.object(w, "ssl_info", return_value={"valid": True, "issuedDaysAgo": 300}), \
                mock.patch.object(w, "redirect_chain", return_value={"hops": [{"url": url, "status": 200}], "finalUrl": url, "title": None, "error": None}):
            with mock.patch.object(w, "authority", return_value=None):
                return APIClient().post("/api/website-check/", {"url": url}, format="json")

    def test_new_lookalike_site_is_high_risk(self):
        res = self._post("https://anz-secure-login.top/verify", 3)
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["verdict"], "high")
        texts = " ".join(s["text"] for s in res.json()["signals"])
        self.assertIn("anz", texts)
        self.assertIn("3 days", texts)

    def test_old_site_is_low_risk(self):
        res = self._post("https://example.com", 4000)
        self.assertEqual(res.json()["verdict"], "low")

    def test_missing_url(self):
        from rest_framework.test import APIClient

        res = APIClient().post("/api/website-check/", {}, format="json")
        self.assertEqual(res.status_code, 400)


class WebsiteCheckAuthorityTests(TestCase):
    """Ahrefs Domain Rating: parsing, graceful failure and attribution flag."""

    def setUp(self):
        from .views import website_check_views as w
        w._dr_cache.clear()

    def test_no_key_skips(self):
        from .views import website_check_views as w
        with patch.dict(os.environ, {"AHREFS_API_KEY": ""}):
            self.assertIsNone(w.domain_rating("example.com"))

    def test_parses_response(self):
        import io
        from .views import website_check_views as w
        body = json.dumps({"domain_rating": {"license": "x", "targets": [{"target": "example.com", "domain_rating": 92.4}]}}).encode()
        class Resp(io.BytesIO):
            def __enter__(self): return self
            def __exit__(self, *a): return False
        with patch.dict(os.environ, {"AHREFS_API_KEY": "k"}), patch.object(w.urllib.request, "urlopen", return_value=Resp(body)) as op:
            info = w.authority("example.com")
            w.authority("example.com")  # cached
        self.assertEqual(info["domainRating"], 92)
        self.assertEqual(op.call_count, 1)

    def test_failure_returns_none(self):
        from .views import website_check_views as w
        with patch.dict(os.environ, {"AHREFS_API_KEY": "k"}), patch.object(w.urllib.request, "urlopen", side_effect=OSError("429")):
            self.assertIsNone(w.authority("example.com"))

    def test_signal_has_attribution(self):
        from .views import website_check_views as w
        signals = w.build_signals("example.com", "example.com", "com", {"found": True, "ageDays": 4000}, {"valid": True}, {"mx": ["x"], "dmarc": "v"}, {"hops": [], "finalUrl": "https://example.com"}, "https", None, {"domain": "example.com", "domainRating": 92})
        dr = [s for s in signals if s.get("attribution") == "ahrefs"]
        self.assertEqual(len(dr), 1)
        self.assertEqual(dr[0]["level"], "good")


class WebsiteCheckScoreTests(TestCase):
    """0 to 100 trust score: sums signal points and never contradicts the verdict."""

    def _score(self, host, domain, suffix, age, dr=None, ssl=True):
        from .views import website_check_views as w
        auth = {"domain": domain, "domainRating": dr} if dr is not None else None
        signals = w.build_signals(host, domain, suffix, {"found": True, "ageDays": age}, {"valid": ssl, "error": "x"}, {"mx": ["x"], "dmarc": "v"}, {"hops": [], "finalUrl": f"https://{host}"}, "https", None, auth)
        level = w.verdict(signals)
        return w.trust_score(signals, level), level

    def test_established_site_scores_high(self):
        score, level = self._score("example.com", "example.com", "com", 4000, dr=92)
        self.assertEqual(level, "low")
        self.assertGreaterEqual(score, 85)

    def test_new_brand_lookalike_scores_low(self):
        score, level = self._score("anz-secure-login.top", "anz-secure-login.top", "top", 5)
        self.assertEqual(level, "high")
        self.assertLessEqual(score, 10)

    def test_score_capped_by_verdict(self):
        from .views import website_check_views as w
        signals = [{"level": "high", "text": "x", "points": 0}, {"level": "good", "text": "y", "points": 40}]
        self.assertEqual(w.trust_score(signals, "high"), 35)
        self.assertEqual(w.trust_score(signals, "caution"), 65)
        self.assertEqual(w.trust_score([{"level": "info", "text": "z", "points": -90}], "low"), 0)


class ExcelValueFormatTests(SimpleTestCase):
    def _fmt(self, value, number_format):
        from types import SimpleNamespace
        from api.views.doc_convert_views import _format_excel_value

        return _format_excel_value(SimpleNamespace(value=value, number_format=number_format))

    def test_currency_and_thousands(self):
        self.assertEqual(self._fmt(2200, "$#,##0"), "$2,200")
        self.assertEqual(self._fmt(-50, "£#,##0.00"), "-£50.00")
        self.assertEqual(self._fmt(1234567, "[$€-x-euro2] #,##0"), "€1,234,567")

    def test_percent_decimals_and_general(self):
        self.assertEqual(self._fmt(0.153, "0.0%"), "15.3%")
        self.assertEqual(self._fmt(12.5, '0.00 "kg"'), "12.50 kg")
        self.assertEqual(self._fmt(3.0, "General"), "3")
        self.assertEqual(self._fmt("text", "@"), "text")

    def test_dates(self):
        import datetime

        self.assertEqual(self._fmt(datetime.date(2027, 1, 5), "yyyy-mm-dd"), "05 Jan 2027")

    def test_alpha_byte_is_ignored_for_colours(self):
        from api.views.doc_convert_views import _excel_color_to_reportlab

        self.assertIsNotNone(_excel_color_to_reportlab("001F4E79"))
        self.assertIsNotNone(_excel_color_to_reportlab("FF1F4E79"))
        self.assertIsNone(_excel_color_to_reportlab(None))
