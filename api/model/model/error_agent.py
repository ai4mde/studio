"""Read-only, user-triggered review of a synchronized activity model."""

from __future__ import annotations

import base64
import binascii
import struct
from typing import Any

from metadata.api.schemas import ExportSingleSystem
from metadata.models import System

from llm.handler import call_openai_vision
from llm.prompt_builder import build_activity_error_detection_prompt
from model.experiment_pipeline import _native_process_snapshot, _saved_process_graph


class ErrorDetectionConflictError(ValueError):
    """The saved model or current revision is not suitable for review."""


_SYNC_BEFORE_DETECTION = (
    "The saved diagram has unsynchronized process changes. "
    "Use Sync with AI before detecting errors."
)


def _saved_export(system: System) -> dict[str, Any]:
    return ExportSingleSystem.model_validate(system).model_dump(mode="json")


def _matches_revision(saved_export: dict[str, Any], revision_export: Any) -> bool:
    try:
        return (
            _saved_process_graph(saved_export) == _saved_process_graph(revision_export)
            and _native_process_snapshot(saved_export) == _native_process_snapshot(revision_export)
        )
    except Exception:  # noqa: BLE001 - malformed saved graph cannot be reviewed safely
        return False


def _validate_png(image_data_url: str) -> None:
    prefix = "data:image/png;base64,"
    if not isinstance(image_data_url, str) or not image_data_url.startswith(prefix):
        raise ValueError("A PNG diagram image is required.")
    encoded = image_data_url[len(prefix):]
    if len(encoded) > 8_000_000:
        raise ValueError("The diagram image is too large.")
    try:
        image = base64.b64decode(encoded, validate=True)
    except binascii.Error as exc:
        raise ValueError("The diagram image is not valid PNG data.") from exc
    if len(image) < 33 or not image.startswith(b"\x89PNG\r\n\x1a\n"):
        raise ValueError("The diagram image is not valid PNG data.")
    width, height = struct.unpack(">II", image[16:24])
    if not (512 <= width <= 5000 and 512 <= height <= 5000):
        raise ValueError("The diagram image dimensions are unsuitable for review.")


def detect_errors(*, system_id: str, revision_id: str, diagram_id: str, image_data_url: str) -> dict[str, str]:
    if not system_id or not str(system_id).strip():
        raise ValueError("system_id must be non-empty")

    try:
        system = System.objects.select_related("current_revision").prefetch_related("diagrams").get(pk=system_id)
    except System.DoesNotExist as exc:
        raise ValueError(f"System {system_id!r} does not exist.") from exc

    # Do not call get_current_revision here: its legacy backfill can write a revision.
    revision = system.current_revision
    if revision is None or not revision.process_text.strip() or not revision.activity_graph:
        raise ErrorDetectionConflictError("Select a generated model with a current revision before detecting errors.")
    if str(revision.id) != revision_id or not any(str(diagram.id) == diagram_id for diagram in system.diagrams.all()):
        raise ErrorDetectionConflictError("The diagram or revision changed. Sync with AI, then detect errors again.")

    saved_export = _saved_export(system)
    if not _matches_revision(saved_export, revision.ai4mde_export):
        raise ErrorDetectionConflictError(_SYNC_BEFORE_DETECTION)

    _validate_png(image_data_url)
    prompt = build_activity_error_detection_prompt(revision.process_text)
    response = call_openai_vision(
        model="gpt-5.4-2026-03-05",
        prompt=prompt,
        image_data_url=image_data_url,
    )
    if not response or not response.strip():
        raise ValueError("The Error Agent returned an empty response.")

    # A save, Sync, refinement, or restore during the call makes the advice stale.
    try:
        latest = System.objects.select_related("current_revision").prefetch_related("diagrams").get(pk=system.id)
    except System.DoesNotExist as exc:
        raise ErrorDetectionConflictError("The model changed during detection. Run Detect Errors again.") from exc
    if latest.current_revision_id != revision.id or not _matches_revision(_saved_export(latest), saved_export):
        raise ErrorDetectionConflictError("The model changed during detection. Run Detect Errors again.")

    return {"response": response.strip(), "revision_id": str(revision.id)}
