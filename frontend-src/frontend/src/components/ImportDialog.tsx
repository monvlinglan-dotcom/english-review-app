import { useState } from "react";
import { ClipboardPaste } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { DuoButton } from "@/components/duo";
import { useImport } from "@/lib/queries";

const PLACEHOLDER = `# 2026-12-20｜主题名称
## 1. 高频卡壳诊断
- 核心语块（Chunk）：strong demand for（对……有强劲需求）
- 地道美式替换：I believe there's strong demand ...
- 我的原话：I think ...
## 2. 拓展地道语块
- 核心语块（Chunk）：lead time（交货期）
  - 例句：That three-month lead time ...
## 3. 纯英文跟读区（Shadowing Zone）
One English sentence per line.
## 4. 场景造句小测验
1. 中文场景句。（目标语块：slow movers）`;

export default function ImportDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [text, setText] = useState("");
  const imp = useImport();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto rounded-3xl border-2 border-duo-line sm:max-w-xl" data-testid="import-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-heading text-2xl font-black">
            <ClipboardPaste className="h-6 w-6 text-duo-blue" />
            粘贴复盘文本
          </DialogTitle>
          <DialogDescription className="text-duo-muted">
            支持 Markdown 或从 Google 文档复制的纯文本。可一次粘贴多天内容，已存在的语块会自动跳过，学习进度不会被重置。
          </DialogDescription>
        </DialogHeader>
        <Textarea
          data-testid="import-textarea"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={PLACEHOLDER}
          className="min-h-[260px] rounded-2xl border-2 border-duo-line bg-[#FBFBFA] font-mono text-[13px] leading-relaxed"
        />
        <div className="flex justify-end gap-3">
          <DuoButton variant="white" size="md" onClick={() => onOpenChange(false)} data-testid="import-cancel-button">
            取消
          </DuoButton>
          <DuoButton
            variant="green"
            size="md"
            data-testid="import-submit-button"
            disabled={!text.trim() || imp.isPending}
            onClick={() =>
              imp.mutate(text, {
                onSuccess: () => {
                  setText("");
                  onOpenChange(false);
                },
              })
            }
          >
            {imp.isPending ? "解析中…" : "一键解析入库"}
          </DuoButton>
        </div>
      </DialogContent>
    </Dialog>
  );
}
