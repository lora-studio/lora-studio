from __future__ import annotations

import statistics
from collections import Counter

from backend.dataset.media.analysis import (
    DEFAULT_BLUR_THRESHOLD,
    classify_shot_framing,
    estimate_clip_tokens,
    has_vlm_filler,
)
from backend.dataset.media.buckets import low_res_threshold
from backend.dataset.schemas import (
    CaptionHealthStats,
    DatasetAnalyticsResponse,
    DatasetItem,
    FpsBucketStat,
    FramingStat,
    OrientationStat,
    ResolutionHealthStats,
    VideoHealthStats,
)
from backend.dataset.service.analytics_warnings import (
    build_image_health_warnings,
    build_video_health_warnings,
)
from backend.dataset.service.common import DatasetNotFoundError, bucket_fps_value
from backend.dataset.service.datasets import get_dataset
from backend.dataset.service.items import list_items
from backend.dataset.service.quality import _cluster_duplicate_indices
from backend.dataset.trigger_utils import compose_caption


def _compute_video_health_stats(active: list[DatasetItem]) -> VideoHealthStats:
    durations = [it.effective_duration_sec or 0.0 for it in active]
    total_duration = round(sum(durations), 3)
    min_duration = round(min(durations), 3) if durations else 0.0
    median_duration = round(statistics.median(durations), 3) if durations else 0.0
    max_duration = round(max(durations), 3) if durations else 0.0
    total_frames = sum(
        it.effective_frame_count if it.effective_frame_count is not None else (it.frame_count or 0)
        for it in active
    )
    trimmed_count = sum(1 for it in active if it.is_trimmed)
    too_short_ids = [it.id for it in active if (it.effective_duration_sec or 0.0) < 1.0]
    too_long_ids = [it.id for it in active if (it.effective_duration_sec or 0.0) > 10.0]

    fps_entries = [
        (it.id, it.fps, *bucket_fps_value(it.fps))
        for it in active
        if it.fps is not None and it.fps > 0.0
    ]
    fps_counts: Counter[tuple[float, str]] = Counter(
        (b_val, b_lbl) for _, _, b_val, b_lbl in fps_entries
    )
    total_with_fps = len(fps_entries)
    fps_distribution = [
        FpsBucketStat(
            label=b_lbl,
            fps=b_val,
            count=cnt,
            percentage=round((cnt / total_with_fps) * 100.0, 1) if total_with_fps > 0 else 0.0,
        )
        for (b_val, b_lbl), cnt in sorted(fps_counts.items(), key=lambda kv: (-kv[1], -kv[0][0]))
    ]
    dominant_fps: float | None = None
    fps_mismatch_ids: list[str] = []
    if fps_distribution:
        dominant_fps = fps_distribution[0].fps
        if len(fps_distribution) > 1:
            fps_mismatch_ids = [
                item_id
                for item_id, raw_fps, _, _ in fps_entries
                if abs(raw_fps - dominant_fps) > 1.0
            ]

    return VideoHealthStats(
        total_duration_sec=total_duration,
        min_duration_sec=min_duration,
        median_duration_sec=median_duration,
        max_duration_sec=max_duration,
        total_frames=total_frames,
        trimmed_count=trimmed_count,
        too_short_count=len(too_short_ids),
        too_long_count=len(too_long_ids),
        too_short_item_ids=too_short_ids,
        too_long_item_ids=too_long_ids,
        dominant_fps=dominant_fps,
        fps_mismatch_count=len(fps_mismatch_ids),
        fps_mismatch_item_ids=fps_mismatch_ids,
        fps_distribution=fps_distribution,
    )


def get_dataset_analytics(dataset_id: str) -> DatasetAnalyticsResponse:
    ds = get_dataset(dataset_id)
    if ds is None:
        raise DatasetNotFoundError("Dataset not found")

    all_items = list_items(dataset_id)
    active = [it for it in all_items if it.status != "excluded"]
    excluded_count = len(all_items) - len(active)
    total_active = len(active)
    min_res = low_res_threshold(ds.target_resolution)

    orient_counts: Counter[str] = Counter()
    framing_counts: Counter[str] = Counter()
    short_sides: list[int] = []
    low_res_ids: list[str] = []
    blurry_ids: list[str] = []
    high_loss_count = 0

    captioned = 0
    trigger_disabled = 0
    filler_count = 0
    over_clip_limit = 0
    word_counts: list[int] = []
    token_counts: list[int] = []
    has_trigger = bool(ds.trigger_word.strip())

    for it in active:
        eff_ar = it.effective_width / max(it.effective_height, 1)
        if 0.92 <= eff_ar <= 1.08:
            orient_counts["square"] += 1
        elif eff_ar < 0.92:
            orient_counts["portrait"] += 1
        else:
            orient_counts["landscape"] += 1

        short_side = min(it.effective_width, it.effective_height)
        short_sides.append(short_side)
        if it.is_low_res:
            low_res_ids.append(it.id)
        if it.is_blurry:
            blurry_ids.append(it.id)
        if it.crop_loss_pct >= 15.0:
            high_loss_count += 1

        cap = it.caption.strip()
        if cap:
            captioned += 1
            effective_cap = compose_caption(
                cap, ds.trigger_word, include_trigger=it.include_trigger
            )
            words = len(effective_cap.split())
            tokens = estimate_clip_tokens(effective_cap)
            word_counts.append(words)
            token_counts.append(tokens)
            if tokens > 75:
                over_clip_limit += 1
            if has_vlm_filler(cap):
                filler_count += 1
            framing_counts[classify_shot_framing(cap)] += 1
        else:
            framing_counts["unclassified"] += 1

        if has_trigger and not it.include_trigger:
            trigger_disabled += 1

    # Count duplicates only among already-hashed items (fast, no forced re-read)
    is_video = ds.modality == "video"
    dup_groups_count = 0
    dup_items_count = 0
    if not is_video:
        hashed_active = [it for it in active if it.dhash or it.sha256]
        dup_clusters, _ = _cluster_duplicate_indices(hashed_active, threshold=8)
        dup_groups_count = len(dup_clusters)
        dup_items_count = sum(len(cluster) - 1 for cluster in dup_clusters)

    def _pct(val: int) -> float:
        return round((val / total_active) * 100.0, 1) if total_active > 0 else 0.0

    orientations = [
        OrientationStat(
            label="portrait",
            count=orient_counts["portrait"],
            percentage=_pct(orient_counts["portrait"]),
        ),
        OrientationStat(
            label="square", count=orient_counts["square"], percentage=_pct(orient_counts["square"])
        ),
        OrientationStat(
            label="landscape",
            count=orient_counts["landscape"],
            percentage=_pct(orient_counts["landscape"]),
        ),
    ]
    framings = [
        FramingStat(
            label="close_up",
            count=framing_counts["close_up"],
            percentage=_pct(framing_counts["close_up"]),
        ),
        FramingStat(
            label="portrait",
            count=framing_counts["portrait"],
            percentage=_pct(framing_counts["portrait"]),
        ),
        FramingStat(
            label="upper_body",
            count=framing_counts["upper_body"],
            percentage=_pct(framing_counts["upper_body"]),
        ),
        FramingStat(
            label="full_body",
            count=framing_counts["full_body"],
            percentage=_pct(framing_counts["full_body"]),
        ),
        FramingStat(
            label="unclassified",
            count=framing_counts["unclassified"],
            percentage=_pct(framing_counts["unclassified"]),
        ),
    ]

    uncaptioned = total_active - captioned
    caption_stats = CaptionHealthStats(
        captioned_count=captioned,
        uncaptioned_count=uncaptioned,
        trigger_disabled_count=trigger_disabled,
        filler_phrase_count=filler_count,
        over_clip_limit_count=over_clip_limit,
        avg_words=round(sum(word_counts) / len(word_counts), 1) if word_counts else 0.0,
        min_words=min(word_counts) if word_counts else 0,
        max_words=max(word_counts) if word_counts else 0,
        avg_clip_tokens=round(sum(token_counts) / len(token_counts), 1) if token_counts else 0.0,
    )

    res_stats = ResolutionHealthStats(
        target_resolution=ds.target_resolution,
        low_res_threshold=min_res,
        low_res_count=len(low_res_ids),
        min_short_side=min(short_sides) if short_sides else 0,
        median_short_side=int(round(statistics.median(short_sides))) if short_sides else 0,
        max_short_side=max(short_sides) if short_sides else 0,
        low_res_item_ids=low_res_ids,
    )

    video_stats: VideoHealthStats | None = None
    if is_video:
        video_stats = _compute_video_health_stats(active)
        warnings = build_video_health_warnings(
            total_active=total_active,
            uncaptioned=uncaptioned,
            filler_count=filler_count,
            min_res=min_res,
            low_res_ids=low_res_ids,
            too_short_ids=video_stats.too_short_item_ids,
            too_long_ids=video_stats.too_long_item_ids,
            dominant_fps=video_stats.dominant_fps,
            fps_mismatch_ids=video_stats.fps_mismatch_item_ids,
            orientations=orientations,
        )
    else:
        warnings = build_image_health_warnings(
            total_active=total_active,
            uncaptioned=uncaptioned,
            filler_count=filler_count,
            min_res=min_res,
            low_res_ids=low_res_ids,
            blurry_ids=blurry_ids,
            dup_groups_count=dup_groups_count,
            dup_items_count=dup_items_count,
            high_loss_count=high_loss_count,
            orientations=orientations,
            framing_counts=framing_counts,
        )

    return DatasetAnalyticsResponse(
        dataset_id=dataset_id,
        modality=ds.modality,
        total_items=len(all_items),
        active_items=total_active,
        excluded_items=excluded_count,
        blur_threshold=DEFAULT_BLUR_THRESHOLD,
        blurry_count=0 if is_video else len(blurry_ids),
        blurry_item_ids=[] if is_video else blurry_ids,
        high_crop_loss_count=0 if is_video else high_loss_count,
        duplicate_groups_count=0 if is_video else dup_groups_count,
        duplicate_items_count=0 if is_video else dup_items_count,
        orientations=orientations,
        framings=framings,
        captions=caption_stats,
        resolution=res_stats,
        video=video_stats,
        warnings=warnings,
    )
