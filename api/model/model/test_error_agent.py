"""Offline Error Agent tests; every provider call is mocked."""

import base64
import struct
import zlib
from copy import deepcopy
from unittest.mock import Mock, patch
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.test import Client, TestCase

from llm.converter import convert_to_ai4mde
from llm.handler import call_openai, call_openai_vision
from llm.prompt_builder import render_activity_graph
from metadata.api.schemas import ExportSingleSystem
from metadata.models import Project, System, SystemRevision, create_system_revision
from model.auth import create_token
from model.error_agent import ErrorDetectionConflictError, detect_errors
from model.experiment_pipeline import import_to_ai4mde


GRAPH = {
    "nodes": [
        {"id": "start", "type": "initial"},
        {"id": "review", "type": "action", "name": "review request"},
        {"id": "end", "type": "final"},
    ],
    "edges": [
        {"source": "start", "target": "review", "type": "control"},
        {"source": "review", "target": "end", "type": "control"},
    ],
}
PROCESS_TEXT = "Review the request, then end the process."


def png_data_url() -> str:
    def chunk(kind: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

    png = b"\x89PNG\r\n\x1a\n"
    png += chunk(b"IHDR", struct.pack(">IIBBBBB", 512, 512, 8, 2, 0, 0, 0))
    png += chunk(b"IDAT", zlib.compress((b"\x00" + b"\xff\xff\xff" * 512) * 512))
    png += chunk(b"IEND", b"")
    return "data:image/png;base64," + base64.b64encode(png).decode("ascii")


class ErrorAgentTests(TestCase):
    def setUp(self):
        user = get_user_model().objects.create_user(username="error-agent-test", password="test-password")
        _, token = create_token(user.username, "test-password")
        self.token = token
        self.client.defaults["HTTP_AUTHORIZATION"] = f"Bearer {token}"
        self.project = Project.objects.create(name="Error Agent test")
        self.system_id = str(uuid4())
        self.diagram_id = str(uuid4())
        exported = convert_to_ai4mde(
            clean_model=GRAPH,
            system_id=self.system_id,
            diagram_id=self.diagram_id,
            name="Review model",
            description="Offline test",
            project_id=str(self.project.id),
        )
        import_to_ai4mde(self.project, exported)
        self.revision = create_system_revision(
            system_id=self.system_id,
            process_text=PROCESS_TEXT,
            pipeline_profile="semantic_deterministic",
            activity_graph=GRAPH,
            ai4mde_export=exported,
        )
        self.detection_body = {
            "system_id": self.system_id,
            "revision_id": str(self.revision.id),
            "diagram_id": self.diagram_id,
            "image_data_url": png_data_url(),
        }

    @patch("model.error_agent.call_openai_vision", return_value="Potential issue: check the final route.\nSuggested refinement instruction: End after review.")
    def test_detects_with_saved_graph_and_text_without_writing(self, llm):
        before_model = ExportSingleSystem.model_validate(System.objects.get(pk=self.system_id)).model_dump(mode="json")
        response = self.client.post(
            "/api/v1/detect-errors", self.detection_body, content_type="application/json"
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["revision_id"], str(self.revision.id))
        self.assertIn("Suggested refinement instruction", response.json()["response"])
        self.assertEqual(SystemRevision.objects.filter(system_id=self.system_id).count(), 1)
        self.assertEqual(System.objects.get(pk=self.system_id).current_revision_id, self.revision.id)
        after_model = ExportSingleSystem.model_validate(System.objects.get(pk=self.system_id)).model_dump(mode="json")
        self.assertEqual(after_model, before_model)
        llm.assert_called_once()
        self.assertEqual(llm.call_args.kwargs["model"], "gpt-5.4-2026-03-05")
        self.assertEqual(llm.call_args.kwargs["image_data_url"], self.detection_body["image_data_url"])
        prompt = llm.call_args.kwargs["prompt"]
        self.assertIn(PROCESS_TEXT, prompt)
        self.assertIn("Follow the visible arrows", prompt)
        self.assertNotIn('"id": "review"', prompt)

    def test_graph_rendering_is_complete_and_independent_of_input_order(self):
        graph = {
            "nodes": [{"id": "b", "name": "réviser"}, {"id": "a", "type": "initial"}],
            "edges": [
                {"source": "b", "target": "a", "type": "control", "label": "retry"},
                {"source": "a", "target": "b", "type": "control"},
            ],
        }
        expected = "\n".join([
            "ActivityGraph deterministic textual rendering v2",
            "NODES",
            'node {"id":"a","type":"initial"}',
            'node {"id":"b","name":"réviser"}',
            "EDGES",
            'edge a (initial) → b (unknown type: "réviser") [type="control"]',
            'edge b (unknown type: "réviser") —[label="retry"]→ a (initial) [type="control"]',
        ])
        self.assertEqual(render_activity_graph(graph), expected)
        self.assertEqual(render_activity_graph({
            "nodes": list(reversed(graph["nodes"])),
            "edges": list(reversed(graph["edges"])),
        }), expected)

    def test_graph_rendering_preserves_branches_loops_parallel_edges_and_input(self):
        graph = {
            "nodes": [
                {"id": "start", "type": "initial"},
                {"id": "choice", "type": "decision", "label": "approved?"},
                {"id": "fork", "type": "fork"},
                {"id": "a", "type": "action", "name": "record leave"},
                {"id": "b", "type": "action", "name": "notify employee"},
                {"id": "join", "type": "join"},
                {"id": "nested", "type": "decision", "label": "retry?"},
                {"id": "end", "type": "final"},
                {"id": "isolated", "type": "action", "name": "unconnected"},
            ],
            "edges": [
                {"source": "start", "target": "choice", "type": "control"},
                {"source": "choice", "target": "fork", "type": "control", "label": "approved"},
                {"source": "choice", "target": "end", "type": "control", "label": "rejected"},
                {"source": "fork", "target": "a", "type": "control"},
                {"source": "fork", "target": "b", "type": "control"},
                {"source": "a", "target": "join", "type": "control"},
                {"source": "b", "target": "join", "type": "object", "condition": "message delivered"},
                {"source": "join", "target": "nested", "type": "control"},
                {"source": "nested", "target": "choice", "type": "control", "label": "retry"},
                {"source": "nested", "target": "end", "type": "control", "label": "done"},
            ],
        }
        before = deepcopy(graph)
        rendering = render_activity_graph(graph)
        self.assertEqual(graph, before)
        self.assertEqual(len([line for line in rendering.splitlines() if line.startswith("node ")]), 9)
        self.assertEqual(len([line for line in rendering.splitlines() if line.startswith("edge ")]), 10)
        self.assertIn('node {"id":"isolated","name":"unconnected","type":"action"}', rendering)
        self.assertIn('edge choice (decision: "approved?") —[label="approved"]→ fork (fork) [type="control"]', rendering)
        self.assertIn('edge b (action: "notify employee") —[condition="message delivered"]→ join (join) [type="object"]', rendering)
        self.assertIn('edge nested (decision: "retry?") —[label="retry"]→ choice (decision: "approved?") [type="control"]', rendering)
        self.assertEqual(render_activity_graph({
            "nodes": list(reversed(graph["nodes"])),
            "edges": list(reversed(graph["edges"])),
        }), rendering)

    def test_graph_rendering_marks_missing_endpoint_without_inventing_a_node(self):
        graph = {
            "nodes": [{"id": "start", "type": "initial"}],
            "edges": [{"source": "start", "target": "missing", "type": "control"}],
        }
        rendering = render_activity_graph(graph)
        self.assertIn('edge start (initial) → missing (unresolved node ID) [type="control"]', rendering)
        self.assertEqual(rendering.count("node {"), 1)

    @patch("model.error_agent.call_openai_vision")
    def test_unsynchronized_saved_edit_is_rejected_before_provider_call(self, llm):
        action = System.objects.get(pk=self.system_id).classifiers.get(data__name="review request")
        action.data["name"] = "approve request"
        action.save(update_fields=["data"])

        response = self.client.post(
            "/api/v1/detect-errors", self.detection_body, content_type="application/json"
        )

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json()["error"], "detection_conflict")
        self.assertEqual(SystemRevision.objects.filter(system_id=self.system_id).count(), 1)
        llm.assert_not_called()

    @patch("model.error_agent.call_openai_vision")
    def test_missing_current_revision_does_not_trigger_legacy_backfill(self, llm):
        System.objects.filter(pk=self.system_id).update(current_revision=None)

        with self.assertRaises(ErrorDetectionConflictError):
            detect_errors(**self.detection_body)

        self.assertIsNone(System.objects.get(pk=self.system_id).current_revision_id)
        self.assertEqual(SystemRevision.objects.filter(system_id=self.system_id).count(), 1)
        llm.assert_not_called()

    @patch("model.error_agent.call_openai_vision")
    def test_change_during_detection_rejects_outdated_response(self, llm):
        def change_revision(**_kwargs):
            create_system_revision(
                system_id=self.system_id,
                process_text=PROCESS_TEXT,
                pipeline_profile="semantic_deterministic",
                activity_graph=GRAPH,
                ai4mde_export=self.revision.ai4mde_export,
            )
            return "Outdated advice"

        llm.side_effect = change_revision

        response = self.client.post(
            "/api/v1/detect-errors", self.detection_body, content_type="application/json"
        )

        self.assertEqual(response.status_code, 409)
        self.assertNotIn("Outdated advice", str(response.content))
        llm.assert_called_once()

    @patch("model.error_agent.call_openai_vision")
    def test_unauthorized_request_does_not_call_provider(self, llm):
        self.client.defaults.pop("HTTP_AUTHORIZATION")
        response = self.client.post(
            "/api/v1/detect-errors", self.detection_body, content_type="application/json"
        )
        self.assertEqual(response.status_code, 401)
        llm.assert_not_called()

    @patch("model.error_agent.call_openai_vision")
    def test_cookie_only_request_does_not_call_provider(self, llm):
        client = Client(enforce_csrf_checks=True)
        client.cookies["key"] = self.token
        response = client.post(
            "/api/v1/detect-errors", self.detection_body, content_type="application/json"
        )
        self.assertEqual(response.status_code, 401)
        llm.assert_not_called()

    @patch("model.error_agent.call_openai_vision")
    def test_bad_image_or_stale_revision_does_not_call_provider(self, llm):
        invalid = {**self.detection_body, "image_data_url": "data:image/png;base64,invalid"}
        self.assertEqual(self.client.post(
            "/api/v1/detect-errors", invalid, content_type="application/json"
        ).status_code, 400)
        stale = {**self.detection_body, "revision_id": str(uuid4())}
        self.assertEqual(self.client.post(
            "/api/v1/detect-errors", stale, content_type="application/json"
        ).status_code, 409)
        llm.assert_not_called()

    def test_vision_call_is_one_plain_text_request_with_frozen_configuration(self):
        completion = Mock()
        completion.choices = [Mock(message=Mock(content="No clear modeling errors found."))]
        with patch("llm.handler.OpenAI") as openai:
            openai.return_value.chat.completions.create.return_value = completion
            response = call_openai_vision(
                model="gpt-5.4-2026-03-05",
                prompt="Review the diagram.",
                image_data_url=png_data_url(),
            )
            self.assertEqual(response, "No clear modeling errors found.")
            kwargs = openai.return_value.chat.completions.create.call_args.kwargs
            self.assertEqual(kwargs["model"], "gpt-5.4-2026-03-05")
            self.assertEqual(kwargs["reasoning_effort"], "medium")
            self.assertEqual(kwargs["messages"][0]["content"][1]["image_url"]["detail"], "high")
            self.assertNotIn("response_format", kwargs)
            self.assertEqual(openai.call_args.kwargs["max_retries"], 0)
            openai.return_value.chat.completions.create.assert_called_once()

    def test_plain_text_call_does_not_request_activity_schema(self):
        completion = Mock()
        completion.choices = [Mock(message=Mock(content="Plain-language advice"))]
        with patch("llm.handler.OpenAI") as openai:
            openai.return_value.chat.completions.create.return_value = completion
            response = call_openai(
                model="gpt-4o-mini",
                prompt='Review this graph: {"nodes": [], "edges": []}',
                auto_activity_response_format=False,
            )
            self.assertEqual(response, "Plain-language advice")
            self.assertNotIn("response_format", openai.return_value.chat.completions.create.call_args.kwargs)

    def test_existing_activity_calls_still_request_activity_schema(self):
        completion = Mock()
        completion.choices = [Mock(message=Mock(content='{"nodes": [], "edges": []}'))]
        with patch("llm.handler.OpenAI") as openai:
            openai.return_value.chat.completions.create.return_value = completion
            call_openai(model="gpt-4o-mini", prompt='Create a graph with {"nodes": [], "edges": []}')
            self.assertEqual(
                openai.return_value.chat.completions.create.call_args.kwargs["response_format"]["type"],
                "json_schema",
            )
