from __future__ import annotations

import asyncio
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from backend.app import create_app
from backend.dataset.schemas import AutotagStartRequest, VideoCaptionStartRequest
from backend.dataset.workers.autotag_manager import AutotagManager
from backend.dataset.workers.video_caption_manager import VideoCaptionManager
from backend.workers._autotag_utils import (
    _build_vlm_prompt,
    _default_image_vlm_prompt,
    _format_caption,
)
from backend.workers._video_caption_vlm import _default_video_prompt


def test_format_caption_preserves_text_without_stripping() -> None:
    sample_a = "  a woman holding a picture of a   mountain  "
    assert _format_caption(sample_a) == "a woman holding a picture of a mountain"

    sample_b = "the photo frame sits on a wooden table"
    assert _format_caption(sample_b) == sample_b

    sample_c = "In this image, a dog runs across the park."
    assert _format_caption(sample_c) == sample_c


def test_format_caption_prepends_trigger_without_duplication() -> None:
    assert _format_caption("portrait in soft light", "ohwx") == "ohwx, portrait in soft light"
    assert _format_caption("ohwx, portrait in soft light", "ohwx") == "ohwx, portrait in soft light"
    assert _format_caption("OHWX, portrait in soft light", "ohwx") == "OHWX, portrait in soft light"
    assert _format_caption("", "ohwx") == "ohwx"


@pytest.mark.parametrize("style", ["detailed", "concise", "booru_tags"])
def test_default_image_vlm_prompt_has_anti_filler_guidance(style: str) -> None:
    prompt = _default_image_vlm_prompt(style)
    low = prompt.lower()
    assert "lora training" not in low
    assert "filler" in low
    assert "subjective" in low
    if style == "booru_tags":
        assert "comma-separated" in low
    else:
        assert "present tense" in low
        assert "start directly with the subject" in low


@pytest.mark.parametrize("style", ["detailed", "motion_focus", "concise"])
def test_default_video_prompt_has_anti_filler_guidance(style: str) -> None:
    prompt = _default_video_prompt(style)
    low = prompt.lower()
    assert "lora training" not in low
    assert "present tense" in low
    assert "start directly with the subject" in low
    assert "filler" in low
    assert "subjective" in low
    if style in ("detailed", "motion_focus"):
        assert "chronological" in low


def test_build_vlm_prompt_uses_custom_prompt_and_ignore_traits() -> None:
    custom = "Describe only pose and lighting."
    default = _default_image_vlm_prompt("detailed")

    assert _build_vlm_prompt({"custom_prompt": custom}, default) == custom
    assert _build_vlm_prompt({"custom_prompt": "   "}, default) == default

    with_ignore = _build_vlm_prompt(
        {"custom_prompt": custom, "ignore_traits": "blue eyes, freckles"},
        default,
    )
    assert with_ignore.startswith(custom)
    assert "Leave out the following traits completely: blue eyes, freckles." in with_ignore
    assert "In this image" not in with_ignore


def test_autotag_and_video_caption_managers_omit_strip_phrases_from_manifest(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("LORA_STUDIO_DATA_DIR", str(tmp_path / "app_data"))
    app = create_app()
    with TestClient(app) as tc:
        # Image dataset (VLM & WD14)
        ds_res = tc.post("/api/datasets", json={"name": "Prompt Test", "trigger_word": "tok"})
        assert ds_res.status_code == 201
        ds_id = ds_res.json()["id"]

        img_dir = tmp_path / "imgs"
        img_dir.mkdir()
        Image.new("RGB", (64, 64), (10, 20, 30)).save(img_dir / "a.png")
        imp = tc.post(f"/api/datasets/{ds_id}/import-folder", json={"folder_path": str(img_dir)})
        assert imp.status_code == 200

        autotag_mgr = AutotagManager()
        captured_autotag: list[dict[str, Any]] = []

        async def _fake_autotag_launch(**kwargs: Any) -> Any:
            captured_autotag.append(kwargs["manifest"])
            return autotag_mgr._complete_empty(ds_id, kwargs["model_name"], "mocked")

        monkeypatch.setattr(autotag_mgr, "_launch_worker", _fake_autotag_launch)

        long_prompt = "Start directly with the subject. " + ("detailed guidance " * 60)
        assert len(long_prompt) > 1000
        asyncio.run(
            autotag_mgr.start(
                ds_id,
                AutotagStartRequest(
                    model="qwen25vl3b",
                    custom_prompt=long_prompt,
                    ignore_traits="glasses",
                ),
            )
        )
        asyncio.run(
            autotag_mgr.start(
                ds_id,
                AutotagStartRequest(model="wd14_swinv2", ignore_traits="monochrome"),
            )
        )

        assert len(captured_autotag) == 2
        for manifest in captured_autotag:
            assert "strip_phrases" not in manifest
        assert captured_autotag[0]["custom_prompt"] == long_prompt.strip()
        assert captured_autotag[0]["ignore_traits"] == "glasses"
        assert captured_autotag[1]["ignore_traits"] == "monochrome"

        # Video dataset
        vds_res = tc.post(
            "/api/datasets",
            json={"name": "Video Prompt Test", "modality": "video", "trigger_word": "vtok"},
        )
        assert vds_res.status_code == 201
        vds_id = vds_res.json()["id"]

        # Create a fake video item directly via service/db mocking list_items + ffmpeg check
        import backend.dataset.workers.video_caption_manager as vcm_mod
        from backend.dataset.schemas import DatasetItem

        fake_video = DatasetItem(
            id="vid1",
            dataset_id=vds_id,
            source_path=str(tmp_path / "clip.mp4"),
            filename="clip.mp4",
            width=640,
            height=480,
            effective_width=640,
            effective_height=480,
            aspect_ratio=1.33,
            bucket_label="640x480",
            caption="",
            tags=[],
            status="ready",
            file_size=1024,
            thumb_url="/thumb",
            image_url="/image",
            media_type="video",
            duration_sec=4.0,
            created_at="2026-01-01T00:00:00Z",
        )
        monkeypatch.setattr(vcm_mod, "resolve_ffmpeg_binaries", lambda: ("ffmpeg", None, None))
        monkeypatch.setattr(vcm_mod.service, "list_items", lambda _ds_id: [fake_video])

        vcap_mgr = VideoCaptionManager()
        captured_vcap: dict[str, Any] = {}

        async def _fake_vcap_launch(**kwargs: Any) -> Any:
            captured_vcap.update(kwargs["manifest"])
            return vcap_mgr._complete_empty(vds_id, kwargs["model_name"], "mocked")

        monkeypatch.setattr(vcap_mgr, "_launch_worker", _fake_vcap_launch)

        asyncio.run(
            vcap_mgr.start(
                vds_id,
                VideoCaptionStartRequest(
                    model="qwen25vl3b",
                    custom_prompt=long_prompt,
                    ignore_traits="hat",
                ),
            )
        )
        assert "strip_phrases" not in captured_vcap
        assert captured_vcap["custom_prompt"] == long_prompt.strip()
        assert captured_vcap["ignore_traits"] == "hat"
