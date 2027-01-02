"""Image format classification, optional codec registration, and import conversion."""

from __future__ import annotations

import hashlib
import logging
import threading
import uuid
from pathlib import Path

from PIL import Image, ImageOps

from backend.path_safety import safe_subpath

logger = logging.getLogger(__name__)

# Formats supported natively across Chromium/WebView2, Pillow, ML workers, and training exporters.
NATIVE_IMAGE_EXTENSIONS: frozenset[str] = frozenset({".png", ".jpg", ".jpeg", ".webp"})

# Still-image formats accepted on import and converted into a native managed copy (.jpg / .png).
CONVERTIBLE_IMAGE_EXTENSIONS: frozenset[str] = frozenset(
    {
        ".heic",
        ".heics",
        ".heif",
        ".heifs",
        ".hif",
        ".avif",
        ".avifs",
        ".jfif",
        ".jpe",
        ".bmp",
        ".dib",
        ".tif",
        ".tiff",
        ".gif",
        ".tga",
        ".jp2",
        ".j2k",
        ".j2c",
        ".jpf",
        ".jpx",
        ".ppm",
        ".pgm",
        ".pbm",
        ".pnm",
        ".qoi",
        ".dds",
        ".pcx",
        ".mpo",
    }
)

# Lossless/uncompressed formats should convert to lossless PNG rather than JPEG.
_LOSSLESS_CONVERT_EXTENSIONS: frozenset[str] = frozenset(
    {
        ".bmp",
        ".dib",
        ".tif",
        ".tiff",
        ".gif",
        ".tga",
        ".ppm",
        ".pgm",
        ".pbm",
        ".pnm",
        ".qoi",
        ".pcx",
    }
)

SUPPORTED_IMAGE_EXTENSIONS: frozenset[str] = NATIVE_IMAGE_EXTENSIONS | CONVERTIBLE_IMAGE_EXTENSIONS

_CODECS_LOCK = threading.Lock()
_CODECS_REGISTERED = False


def ensure_image_codecs_registered() -> None:
    """Register optional Pillow image plugins (such as HEIC/HEIF via pillow-heif) once."""
    global _CODECS_REGISTERED
    if _CODECS_REGISTERED:
        return
    with _CODECS_LOCK:
        if _CODECS_REGISTERED:
            return
        try:
            import pillow_heif

            pillow_heif.register_heif_opener()
        except ImportError:
            logger.debug("pillow-heif is not installed; HEIC/HEIF decoding is unavailable.")
        except Exception as exc:  # pragma: no cover - defensive guard
            logger.warning("Failed to register HEIF image opener: %s", exc)
        _CODECS_REGISTERED = True


def needs_import_conversion(path: Path) -> bool:
    """Return True when an accepted image format should be converted on import."""
    return path.suffix.lower() in CONVERTIBLE_IMAGE_EXTENSIONS


def external_converted_stem(source_path: Path) -> str:
    """Return a deterministic stem for an external image converted into managed project storage."""
    digest = hashlib.sha256(str(source_path.resolve()).encode("utf-8")).hexdigest()[:16]
    return f"ext_{digest}"


def external_converted_candidates(converted_dir: Path, source_path: Path) -> tuple[str, str]:
    """Return possible converted paths (.jpg / .png) for deduplicating external re-imports."""
    stem = external_converted_stem(source_path)
    return (
        str(safe_subpath(converted_dir, f"{stem}.jpg").resolve()),
        str(safe_subpath(converted_dir, f"{stem}.png").resolve()),
    )


def _has_alpha(img: Image.Image) -> bool:
    if "A" in img.getbands():
        return True
    return img.mode == "P" and "transparency" in img.info


def _normalize_image_mode(img: Image.Image, *, want_alpha: bool) -> Image.Image:
    if img.mode.startswith("I;16"):
        # Downscale 16-bit grayscale to 8-bit without clipping values > 255.
        img = img.point(lambda px: px * (1.0 / 256.0)).convert("L")
    if want_alpha:
        return img.convert("RGBA") if img.mode != "RGBA" else img
    return img.convert("RGB") if img.mode != "RGB" else img


def _is_rgb_compatible_icc(source_mode: str, raw_icc: object) -> bytes | None:
    """Keep an ICC profile only when the source and profile colour space are RGB-compatible."""
    if source_mode not in ("RGB", "RGBA", "RGBX", "RGBa", "P"):
        return None
    if not isinstance(raw_icc, bytes) or len(raw_icc) < 20:
        return None
    # ICC profile header bytes 16..20 hold the data colour space signature (e.g. b"RGB ").
    if raw_icc[16:20] != b"RGB ":
        return None
    return raw_icc


def convert_image_for_import(
    source_path: Path,
    converted_dir: Path,
    output_stem: str,
) -> tuple[Path, str]:
    """Convert a non-native image (e.g. HEIC/AVIF/TIFF/BMP) into a managed JPEG or PNG file.

    Returns ``(converted_file_path, display_filename)``.
    The original file on disk is never modified by this function.
    """
    ensure_image_codecs_registered()
    converted_dir.mkdir(parents=True, exist_ok=True)

    with Image.open(source_path) as raw:
        raw.load()
        img = ImageOps.exif_transpose(raw)
        has_alpha = _has_alpha(img)
        use_png = has_alpha or source_path.suffix.lower() in _LOSSLESS_CONVERT_EXTENSIONS
        normalized = _normalize_image_mode(img, want_alpha=has_alpha)
        icc_profile = _is_rgb_compatible_icc(img.mode, img.info.get("icc_profile"))
        if icc_profile is None:
            normalized.info.pop("icc_profile", None)

        target_ext = ".png" if use_png else ".jpg"
        target_path = safe_subpath(converted_dir, f"{output_stem}{target_ext}")
        tmp_path = target_path.with_name(
            f".{target_path.stem}.{uuid.uuid4().hex[:8]}.tmp{target_ext}"
        )
        try:
            save_kwargs: dict[str, object] = {}
            if icc_profile is not None:
                save_kwargs["icc_profile"] = icc_profile
            if use_png:
                normalized.save(tmp_path, format="PNG", **save_kwargs)
            else:
                normalized.save(tmp_path, format="JPEG", quality=95, subsampling=0, **save_kwargs)
            tmp_path.replace(target_path)
        except Exception:
            tmp_path.unlink(missing_ok=True)
            raise

    display_name = f"{source_path.stem}{target_ext}"
    return target_path, display_name
