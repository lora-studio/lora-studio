import { BarChart3, Images } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import type {
  BucketDistributionResponse,
  DatasetAnalyticsResponse,
  DatasetItem,
  DatasetSummary,
} from "@/lib/api";
import { BucketActionableLists } from "./BucketActionableLists";
import { BucketDistributionCharts } from "./BucketDistributionCharts";
import { BucketHealthHeader } from "./BucketHealthHeader";

interface BucketVisualizerProps {
  activeDataset?: DatasetSummary | null;
  distribution: BucketDistributionResponse | null;
  analytics: DatasetAnalyticsResponse | null;
  itemsById: Map<string, DatasetItem>;
  onOpenData?: () => void;
  onOpenPhotoView: (item: DatasetItem) => void;
  onOpenPhotoCrop: (item: DatasetItem) => void;
  onUpscalePhoto: (itemId: string) => void;
  onOpenAutotag: () => void;
  onOpenDuplicates: () => void;
  onOpenUpscaleLowRes: () => void;
  onOpenAutoCrop: () => void;
  onCleanVlmFiller: () => void;
  onFilterGallery: (qualityFilter: string) => void;
}

export function BucketVisualizer({
  activeDataset = null,
  distribution,
  analytics,
  itemsById,
  onOpenData,
  onOpenPhotoView,
  onOpenPhotoCrop,
  onUpscalePhoto,
  onOpenAutotag,
  onOpenDuplicates,
  onOpenUpscaleLowRes,
  onOpenAutoCrop,
  onCleanVlmFiller,
  onFilterGallery,
}: BucketVisualizerProps) {
  if (!distribution || distribution.total_items === 0) {
    return (
      <Card>
        <CardContent>
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <BarChart3 />
              </EmptyMedia>
              <EmptyTitle>No dataset analytics yet</EmptyTitle>
              <EmptyDescription>
                Import images to inspect Aspect Ratio Buckets, resolution health, framing balance,
                and caption quality.
              </EmptyDescription>
            </EmptyHeader>
            {onOpenData && (
              <EmptyContent>
                <Button type="button" size="sm" onClick={onOpenData}>
                  <Images className="size-3.5" aria-hidden="true" />
                  Go to Data to Import
                </Button>
              </EmptyContent>
            )}
          </Empty>
        </CardContent>
      </Card>
    );
  }

  const maxCount = Math.max(...distribution.buckets.map((b) => b.count), 1);
  const riskyItems = distribution.assignments
    .filter((a) => a.crop_loss_pct >= 12)
    .sort((a, b) => b.crop_loss_pct - a.crop_loss_pct);

  const lowResItems = (analytics?.resolution.low_res_item_ids ?? [])
    .map((id) => itemsById.get(id))
    .filter((it): it is DatasetItem => Boolean(it));

  const blurryItems = (analytics?.blurry_item_ids ?? [])
    .map((id) => itemsById.get(id))
    .filter((it): it is DatasetItem => Boolean(it));

  return (
    <div className="space-y-5">
      <BucketHealthHeader
        activeDataset={activeDataset}
        distribution={distribution}
        analytics={analytics}
        onOpenAutotag={onOpenAutotag}
        onOpenDuplicates={onOpenDuplicates}
        onCleanVlmFiller={onCleanVlmFiller}
        onOpenUpscaleLowRes={onOpenUpscaleLowRes}
        onOpenAutoCrop={onOpenAutoCrop}
        onFilterGallery={onFilterGallery}
      />

      <BucketDistributionCharts
        distribution={distribution}
        analytics={analytics}
        maxCount={maxCount}
        onOpenAutoCrop={onOpenAutoCrop}
      />

      <BucketActionableLists
        lowResItems={lowResItems}
        blurryItems={blurryItems}
        riskyItems={riskyItems}
        itemsById={itemsById}
        onOpenPhotoView={onOpenPhotoView}
        onOpenPhotoCrop={onOpenPhotoCrop}
        onUpscalePhoto={onUpscalePhoto}
        onOpenUpscaleLowRes={onOpenUpscaleLowRes}
        onFilterGallery={onFilterGallery}
      />
    </div>
  );
}
