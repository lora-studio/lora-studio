import { RefreshCw, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
import type { BackendLifecycleStatus } from "@/lib/runtime/backend-lifecycle";

interface BackendStatusCardProps {
  backendStatus: BackendLifecycleStatus;
  onRetry: () => void;
}

export function BackendStatusCard({ backendStatus, onRetry }: BackendStatusCardProps) {
  return (
    <div className="flex h-full items-center justify-center p-6">
      <Card className="w-full max-w-md text-center shadow-lg">
        <CardHeader className="items-center">
          <div className="mb-2 flex justify-center">
            {backendStatus.state === "error" ? (
              <WifiOff className="size-10 text-amber-500" />
            ) : (
              <Spinner className="size-10 text-primary" />
            )}
          </div>
          <CardTitle>
            {backendStatus.state === "bootstrapping"
              ? "Bootstrapping Local Python Engine"
              : backendStatus.state === "error"
                ? "Backend Engine Disconnected"
                : "Starting LoRA Studio Backend"}
          </CardTitle>
          <CardDescription>{backendStatus.message}</CardDescription>
        </CardHeader>

        {backendStatus.progress !== null && backendStatus.state !== "error" && (
          <CardContent className="space-y-1.5">
            <Progress value={backendStatus.progress} className="gap-1.5" />
            <div className="text-xs tabular-nums text-muted-foreground">
              {backendStatus.progress}%
            </div>
          </CardContent>
        )}

        {backendStatus.state === "error" && (
          <CardFooter className="justify-center">
            <Button type="button" size="sm" onClick={onRetry}>
              <RefreshCw className="size-3.5" />
              Retry Connection
            </Button>
          </CardFooter>
        )}
      </Card>
    </div>
  );
}
