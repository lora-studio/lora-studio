"""Health warning builders for image and video dataset analytics."""

from __future__ import annotations

from collections import Counter

from backend.dataset.schemas import HealthWarning, OrientationStat


def build_image_health_warnings(
    *,
    total_active: int,
    uncaptioned: int,
    trigger_word: str,
    missing_trigger: int,
    filler_count: int,
    min_res: int,
    low_res_ids: list[str],
    blurry_ids: list[str],
    dup_groups_count: int,
    dup_items_count: int,
    high_loss_count: int,
    orientations: list[OrientationStat],
    framing_counts: Counter[str],
) -> list[HealthWarning]:
    warnings: list[HealthWarning] = []
    trigger_low = trigger_word.strip().lower()
    if uncaptioned > 0:
        warnings.append(
            HealthWarning(
                code="uncaptioned",
                severity="error" if uncaptioned == total_active else "warning",
                title=f"{uncaptioned} image(s) missing captions",
                detail="Run VLM Auto-Tag or add captions manually before training.",
                count=uncaptioned,
            )
        )
    if trigger_low and missing_trigger > 0:
        warnings.append(
            HealthWarning(
                code="missing_trigger",
                severity="warning",
                title=f'{missing_trigger} caption(s) missing trigger word "{trigger_word}"',
                detail=(
                    "Use Batch Edit → Prepend Trigger Word so every training sample "
                    "activates the concept."
                ),
                count=missing_trigger,
            )
        )
    if filler_count > 0:
        warnings.append(
            HealthWarning(
                code="vlm_filler",
                severity="warning",
                title=f"{filler_count} caption(s) contain VLM filler phrases",
                detail=(
                    'Phrases like "In this image..." or "cinematic lighting" hurt '
                    "Flux/SDXL generalization. Run Blacklist Cleanup."
                ),
                count=filler_count,
            )
        )
    if low_res_ids:
        warnings.append(
            HealthWarning(
                code="low_res",
                severity="warning",
                title=f"{len(low_res_ids)} image(s) below {min_res}px short side",
                detail=(
                    "Upscale small images or exclude them to avoid blurry textures in your LoRA."
                ),
                count=len(low_res_ids),
            )
        )
    if blurry_ids:
        warnings.append(
            HealthWarning(
                code="blurry",
                severity="warning",
                title=f"{len(blurry_ids)} potentially blurry / soft image(s)",
                detail=(
                    "Inspect low-sharpness shots (especially video frames) and "
                    "exclude out-of-focus ones."
                ),
                count=len(blurry_ids),
            )
        )
    if dup_groups_count > 0:
        warnings.append(
            HealthWarning(
                code="duplicates",
                severity="warning",
                title=(
                    f"{dup_groups_count} duplicate / near-duplicate group(s) "
                    f"({dup_items_count} extra)"
                ),
                detail=(
                    "Repeated frames cause overfitting. Open Duplicate Cleaner to "
                    "keep only the sharpest copy."
                ),
                count=dup_items_count,
            )
        )
    if high_loss_count > 0:
        warnings.append(
            HealthWarning(
                code="high_crop_loss",
                severity="info",
                title=f"{high_loss_count} image(s) with ≥15% bucket crop loss",
                detail=(
                    "Use Smart Auto-Crop or manual Crop frames so heads/subjects aren't cut off."
                ),
                count=high_loss_count,
            )
        )
    if total_active >= 8:
        max_orient = max(orientations, key=lambda o: o.percentage)
        if max_orient.percentage >= 85.0:
            warnings.append(
                HealthWarning(
                    code="orientation_skew",
                    severity="info",
                    title=f"{max_orient.percentage}% of images are {max_orient.label}",
                    detail=(
                        "Consider mixing portrait, square, and landscape shots for "
                        "flexible framing."
                    ),
                    count=max_orient.count,
                )
            )
        classified_framing = total_active - framing_counts["unclassified"]
        if classified_framing >= 6 and framing_counts["full_body"] == 0:
            warnings.append(
                HealthWarning(
                    code="no_full_body",
                    severity="info",
                    title="No full-body shots detected in captions",
                    detail=(
                        "Datasets with only close-ups/portraits often struggle to "
                        "generate full-body poses."
                    ),
                    count=0,
                )
            )
    return warnings


def build_video_health_warnings(
    *,
    total_active: int,
    uncaptioned: int,
    trigger_word: str,
    missing_trigger: int,
    filler_count: int,
    min_res: int,
    low_res_ids: list[str],
    too_short_ids: list[str],
    too_long_ids: list[str],
    dominant_fps: float | None,
    fps_mismatch_ids: list[str],
    orientations: list[OrientationStat],
) -> list[HealthWarning]:
    warnings: list[HealthWarning] = []
    trigger_low = trigger_word.strip().lower()
    if uncaptioned > 0:
        warnings.append(
            HealthWarning(
                code="uncaptioned",
                severity="error" if uncaptioned == total_active else "warning",
                title=f"{uncaptioned} clip(s) missing captions",
                detail="Add motion-aware captions manually or extract keyframes before training.",
                count=uncaptioned,
            )
        )
    if trigger_low and missing_trigger > 0:
        warnings.append(
            HealthWarning(
                code="missing_trigger",
                severity="warning",
                title=f'{missing_trigger} caption(s) missing trigger word "{trigger_word}"',
                detail="Use Batch Edit → Prepend Trigger Word so every clip activates the concept.",
                count=missing_trigger,
            )
        )
    if filler_count > 0:
        warnings.append(
            HealthWarning(
                code="vlm_filler",
                severity="warning",
                title=f"{filler_count} caption(s) contain VLM filler phrases",
                detail="Run Blacklist Cleanup to remove generic filler phrases.",
                count=filler_count,
            )
        )
    if low_res_ids:
        warnings.append(
            HealthWarning(
                code="low_res",
                severity="warning",
                title=f"{len(low_res_ids)} clip(s) below {min_res}px short side",
                detail="Exclude low-resolution clips or lower the target resolution.",
                count=len(low_res_ids),
            )
        )
    if too_short_ids:
        warnings.append(
            HealthWarning(
                code="too_short",
                severity="warning",
                title=f"{len(too_short_ids)} clip(s) shorter than 1.0s",
                detail="Very short clips lack temporal context for Video LoRA training.",
                count=len(too_short_ids),
            )
        )
    if too_long_ids:
        warnings.append(
            HealthWarning(
                code="too_long",
                severity="info",
                title=f"{len(too_long_ids)} clip(s) longer than 10.0s",
                detail="Consider trimming long clips into focused 2s–8s segments in the Inspector.",
                count=len(too_long_ids),
            )
        )
    if fps_mismatch_ids and dominant_fps is not None:
        warnings.append(
            HealthWarning(
                code="fps_mismatch",
                severity="warning",
                title=f"{len(fps_mismatch_ids)} clip(s) differ from dominant {dominant_fps:g} fps",
                detail="Consistent frame rates keep motion speed uniform across training clips.",
                count=len(fps_mismatch_ids),
            )
        )
    if total_active >= 8:
        max_orient = max(orientations, key=lambda o: o.percentage)
        if max_orient.percentage >= 85.0:
            warnings.append(
                HealthWarning(
                    code="orientation_skew",
                    severity="info",
                    title=f"{max_orient.percentage}% of clips are {max_orient.label}",
                    detail="Consider mixing aspect ratios if you want flexible framing.",
                    count=max_orient.count,
                )
            )
    return warnings
