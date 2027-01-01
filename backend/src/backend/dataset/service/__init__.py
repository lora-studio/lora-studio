from __future__ import annotations

from backend.dataset.service.analytics import get_dataset_analytics
from backend.dataset.service.batch_captions import batch_clean_captions, batch_find_replace
from backend.dataset.service.batch_triggers import (
    apply_trigger_word,
    batch_set_include_trigger,
    get_batch_undo_status,
    undo_last_batch_caption,
)
from backend.dataset.service.common import (
    _MAX_USER_REGEX_LENGTH,
    DatasetBusyError,
    DatasetNotFoundError,
    clear_batch_undo_store,
    parse_tags_from_caption,
)
from backend.dataset.service.datasets import (
    create_dataset,
    delete_dataset,
    delete_dataset_with_workers,
    get_dataset,
    list_datasets,
    update_dataset,
)
from backend.dataset.service.ingest import (
    import_folder,
    import_paths,
    ingest_image_file,
    ingest_video_file,
)
from backend.dataset.service.items import (
    batch_set_status,
    delete_items,
    get_item,
    list_items,
    resolve_item_image,
    resolve_item_media,
    resolve_item_original,
    resolve_item_sprite,
    resolve_item_thumbnail,
    update_item,
)
from backend.dataset.service.media import (
    commit_modified_item_image,
    prepare_managed_edit_target,
    transform_item_image,
)
from backend.dataset.service.quality import (
    analyze_dataset_items,
    find_duplicates,
    get_bucket_distribution,
    get_tag_frequencies,
)
from backend.dataset.service.trash import (
    empty_trash,
    list_trashed_datasets,
    permanently_delete_dataset,
    purge_expired_trashed_datasets,
    restore_dataset,
    trash_dataset,
)
from backend.dataset.service.uploads import (
    import_staged_dir,
    stage_and_import_collection_uploads,
    stage_and_import_dataset_uploads,
    stream_uploads_to_dir,
)
from backend.dataset.service.variants import (
    activate_item_original,
    activate_item_variant,
    delete_item_variant,
    delete_item_variants,
    list_item_variants,
    prune_inactive_variants,
    resolve_upscale_base_path,
    resolve_variant_image,
    save_item_upscale_variant,
)
from backend.dataset.service.video_edit import (
    apply_video_trim,
    commit_keyframes_to_dataset,
    commit_modified_video_item,
    create_keyframe_preview,
    export_keyframes_to_folder,
    export_keyframes_to_zip,
    resolve_keyframe_preview_file,
    revert_video_original,
    shutdown_keyframe_sessions,
)

# Monkeypatched in tests (test_security_fixes.py) to verify regex timeout handling.
_USER_REGEX_TIMEOUT_SECONDS = 0.5

__all__ = [
    "_MAX_USER_REGEX_LENGTH",
    "_USER_REGEX_TIMEOUT_SECONDS",
    "DatasetBusyError",
    "DatasetNotFoundError",
    "activate_item_original",
    "activate_item_variant",
    "analyze_dataset_items",
    "apply_trigger_word",
    "apply_video_trim",
    "batch_clean_captions",
    "batch_find_replace",
    "batch_set_include_trigger",
    "batch_set_status",
    "clear_batch_undo_store",
    "commit_keyframes_to_dataset",
    "commit_modified_item_image",
    "commit_modified_video_item",
    "create_dataset",
    "create_keyframe_preview",
    "delete_dataset",
    "delete_dataset_with_workers",
    "delete_item_variant",
    "delete_item_variants",
    "delete_items",
    "empty_trash",
    "export_keyframes_to_folder",
    "export_keyframes_to_zip",
    "find_duplicates",
    "get_batch_undo_status",
    "get_bucket_distribution",
    "get_dataset",
    "get_dataset_analytics",
    "get_item",
    "get_tag_frequencies",
    "import_folder",
    "import_paths",
    "import_staged_dir",
    "ingest_image_file",
    "ingest_video_file",
    "list_datasets",
    "list_item_variants",
    "list_items",
    "list_trashed_datasets",
    "parse_tags_from_caption",
    "permanently_delete_dataset",
    "prepare_managed_edit_target",
    "prune_inactive_variants",
    "purge_expired_trashed_datasets",
    "resolve_item_image",
    "resolve_item_media",
    "resolve_item_original",
    "resolve_item_sprite",
    "resolve_item_thumbnail",
    "resolve_keyframe_preview_file",
    "resolve_upscale_base_path",
    "resolve_variant_image",
    "restore_dataset",
    "revert_video_original",
    "save_item_upscale_variant",
    "shutdown_keyframe_sessions",
    "stage_and_import_collection_uploads",
    "stage_and_import_dataset_uploads",
    "stream_uploads_to_dir",
    "transform_item_image",
    "trash_dataset",
    "undo_last_batch_caption",
    "update_dataset",
    "update_item",
]
