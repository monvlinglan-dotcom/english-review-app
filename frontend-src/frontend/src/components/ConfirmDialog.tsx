import type { ReactNode } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DuoButton } from "@/components/duo";

export default function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = "确认",
  onConfirm,
  testId = "confirm-dialog",
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  description?: ReactNode;
  confirmLabel?: string;
  onConfirm: () => void;
  testId?: string;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-3xl border-2 border-duo-line sm:max-w-md" data-testid={testId}>
        <DialogHeader>
          <DialogTitle className="font-heading text-xl font-black">{title}</DialogTitle>
          {description && <DialogDescription className="text-duo-muted">{description}</DialogDescription>}
        </DialogHeader>
        <div className="mt-2 flex justify-end gap-3">
          <DuoButton variant="white" size="sm" onClick={() => onOpenChange(false)} data-testid={`${testId}-cancel`}>
            取消
          </DuoButton>
          <DuoButton
            variant="red"
            size="sm"
            data-testid={`${testId}-confirm`}
            onClick={() => {
              onConfirm();
              onOpenChange(false);
            }}
          >
            {confirmLabel}
          </DuoButton>
        </div>
      </DialogContent>
    </Dialog>
  );
}
