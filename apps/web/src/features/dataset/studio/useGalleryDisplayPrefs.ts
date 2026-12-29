import { useEffect, useState } from "react";
import {
  GALLERY_ASPECT_MODES,
  GALLERY_DISPLAY_MODES,
  GALLERY_TILE_SIZE_BOUNDS,
  type GalleryAspectMode,
  type GalleryDisplayMode,
} from "@/features/dataset/gallery/galleryTypes";
import {
  readStoredEnum,
  readStoredNumber,
  UI_STORAGE_KEYS,
  writeStoredNumber,
  writeStoredString,
} from "@/lib/app/ui-state";

export function useGalleryDisplayPrefs(modality: "image" | "video") {
  const [galleryDisplayMode, setGalleryDisplayMode] = useState<GalleryDisplayMode>(() =>
    readStoredEnum(UI_STORAGE_KEYS.galleryDisplayMode, GALLERY_DISPLAY_MODES, "caption"),
  );
  const [galleryAspectMode, setGalleryAspectMode] = useState<GalleryAspectMode>(() =>
    readStoredEnum(UI_STORAGE_KEYS.galleryAspectMode, GALLERY_ASPECT_MODES, "square"),
  );
  const [imageTileSize, setImageTileSize] = useState<number>(() =>
    readStoredNumber(
      UI_STORAGE_KEYS.galleryTileSizeImage,
      GALLERY_TILE_SIZE_BOUNDS.image.min,
      GALLERY_TILE_SIZE_BOUNDS.image.max,
      GALLERY_TILE_SIZE_BOUNDS.image.default,
    ),
  );
  const [videoTileSize, setVideoTileSize] = useState<number>(() =>
    readStoredNumber(
      UI_STORAGE_KEYS.galleryTileSizeVideo,
      GALLERY_TILE_SIZE_BOUNDS.video.min,
      GALLERY_TILE_SIZE_BOUNDS.video.max,
      GALLERY_TILE_SIZE_BOUNDS.video.default,
    ),
  );

  useEffect(() => {
    writeStoredString(UI_STORAGE_KEYS.galleryDisplayMode, galleryDisplayMode);
  }, [galleryDisplayMode]);

  useEffect(() => {
    writeStoredString(UI_STORAGE_KEYS.galleryAspectMode, galleryAspectMode);
  }, [galleryAspectMode]);

  useEffect(() => {
    writeStoredNumber(UI_STORAGE_KEYS.galleryTileSizeImage, imageTileSize);
  }, [imageTileSize]);

  useEffect(() => {
    writeStoredNumber(UI_STORAGE_KEYS.galleryTileSizeVideo, videoTileSize);
  }, [videoTileSize]);

  const currentTileSize = modality === "video" ? videoTileSize : imageTileSize;
  const setCurrentTileSize = modality === "video" ? setVideoTileSize : setImageTileSize;

  return {
    galleryDisplayMode,
    setGalleryDisplayMode,
    galleryAspectMode,
    setGalleryAspectMode,
    currentTileSize,
    setCurrentTileSize,
  };
}
