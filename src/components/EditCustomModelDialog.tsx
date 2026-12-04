import React, { useState, useEffect } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ipc } from "@/ipc/types";
import { useSettings } from "@/hooks/useSettings";
import { useMutation } from "@tanstack/react-query";
import { showError, showSuccess } from "@/lib/toast";
import { replaceRecentModelIdentity } from "@/lib/recentModels";

interface Model {
  id?: number;
  apiName: string;
  displayName: string;
  description?: string;
  maxOutputTokens?: number;
  contextWindow?: number;
  type: "cloud" | "custom";
  tag?: string;
}

interface EditCustomModelDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  providerId: string;
  model: Model | null;
  models?: Array<{
    id?: number;
    apiName: string;
    type?: "cloud" | "custom" | "local";
  }>;
}

export function EditCustomModelDialog({
  isOpen,
  onClose,
  onSuccess,
  providerId,
  model,
  models,
}: EditCustomModelDialogProps) {
  const [apiName, setApiName] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [description, setDescription] = useState("");
  const [maxOutputTokens, setMaxOutputTokens] = useState<string>("");
  const [contextWindow, setContextWindow] = useState<string>("");
  const { settings, updateSettings } = useSettings();

  useEffect(() => {
    if (model) {
      setApiName(model.apiName);
      setDisplayName(model.displayName);
      setDescription(model.description || "");
      setMaxOutputTokens(model.maxOutputTokens?.toString() || "");
      setContextWindow(model.contextWindow?.toString() || "");
    }
  }, [model]);

  const mutation = useMutation({
    mutationFn: async () => {
      if (!model) throw new Error("مدلی برای ویرایش انتخاب نشده است");
      if (model.id === undefined)
        throw new Error("شناسهٔ مدل سفارشی موجود نیست");

      const newParams = {
        apiName,
        displayName,
        providerId,
        description: description || undefined,
        maxOutputTokens: maxOutputTokens
          ? parseInt(maxOutputTokens, 10)
          : undefined,
        contextWindow: contextWindow ? parseInt(contextWindow, 10) : undefined,
      };

      if (!newParams.apiName) throw new Error("نام API مدل الزامی است");
      if (!newParams.displayName) throw new Error("نام نمایشی مدل الزامی است");
      if (maxOutputTokens && isNaN(newParams.maxOutputTokens ?? NaN))
        throw new Error("حداکثر توکن خروجی باید یک عدد معتبر باشد");
      if (contextWindow && isNaN(newParams.contextWindow ?? NaN))
        throw new Error("پنجرهٔ زمینه باید یک عدد معتبر باشد");

      return ipc.languageModel.updateCustomModel({
        id: model.id,
        providerId: newParams.providerId,
        displayName: newParams.displayName,
        apiName: newParams.apiName,
        description: newParams.description,
        maxOutputTokens: newParams.maxOutputTokens,
        contextWindow: newParams.contextWindow,
      });
    },
    onSuccess: async (customModelId) => {
      if (!model) return;
      if (settings) {
        const legacyResolvedModel = models?.find(
          (candidate) => candidate.apiName === model.apiName,
        );
        const includeLegacyIdless =
          legacyResolvedModel?.type === "custom" &&
          legacyResolvedModel.id === model.id;
        const previousModel = {
          provider: providerId,
          name: model.apiName,
          customModelId: model.id,
        };
        const replacementModel = {
          provider: providerId,
          name: apiName,
          customModelId,
        };
        const [selectedModel] = replaceRecentModelIdentity(
          [settings.selectedModel],
          previousModel,
          replacementModel,
          { includeLegacyIdless },
        )!;
        const recentModels = replaceRecentModelIdentity(
          settings.recentModels,
          previousModel,
          replacementModel,
          { includeLegacyIdless },
        );
        const selectedModelChanged = selectedModel !== settings.selectedModel;
        const recentModelsChanged = recentModels?.some(
          (recentModel, index) =>
            recentModel !== settings.recentModels?.[index],
        );
        if (selectedModelChanged || recentModelsChanged) {
          try {
            await updateSettings({
              ...(selectedModelChanged ? { selectedModel } : {}),
              ...(recentModelsChanged ? { recentModels } : {}),
            });
          } catch {
            showError("به‌روزرسانی تنظیمات ناموفق بود");
            return; // stop closing dialog
          }
        }
      }
      showSuccess("مدل سفارشی با موفقیت به‌روزرسانی شد!");
      onSuccess();
      onClose();
    },
    onError: (error) => {
      showError(error);
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    mutation.mutate();
  };

  const handleClose = () => {
    if (!mutation.isPending) {
      onClose();
    }
  };

  if (!model) return null;

  return (
    <Dialog open={isOpen} onOpenChange={handleClose}>
      <DialogContent className="sm:max-w-[525px]">
        <DialogHeader>
          <DialogTitle>ویرایش مدل سفارشی</DialogTitle>
          <DialogDescription>
            پیکربندی مدل زبانی انتخاب‌شده را تغییر دهید.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit}>
          <div className="grid gap-4 py-4">
            <div className="grid grid-cols-4 items-center gap-4">
              <Label htmlFor="edit-model-id" className="text-right">
                شناسهٔ مدل*
              </Label>
              <Input
                id="edit-model-id"
                value={apiName}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                  setApiName(e.target.value)
                }
                className="col-span-3"
                placeholder="باید با مدل مورد انتظار API یکسان باشد"
                required
                disabled={mutation.isPending}
              />
            </div>
            <div className="grid grid-cols-4 items-center gap-4">
              <Label htmlFor="edit-model-name" className="text-right">
                نام*
              </Label>
              <Input
                id="edit-model-name"
                value={displayName}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                  setDisplayName(e.target.value)
                }
                className="col-span-3"
                placeholder="نام خوانا برای مدل"
                required
                disabled={mutation.isPending}
              />
            </div>
            <div className="grid grid-cols-4 items-center gap-4">
              <Label htmlFor="edit-description" className="text-right">
                توضیحات
              </Label>
              <Input
                id="edit-description"
                value={description}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                  setDescription(e.target.value)
                }
                className="col-span-3"
                placeholder="اختیاری: توانایی‌های مدل را شرح دهید"
                disabled={mutation.isPending}
              />
            </div>
            <div className="grid grid-cols-4 items-center gap-4">
              <Label htmlFor="edit-max-output-tokens" className="text-right">
                حداکثر توکن خروجی
              </Label>
              <Input
                id="edit-max-output-tokens"
                type="number"
                value={maxOutputTokens}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                  setMaxOutputTokens(e.target.value)
                }
                className="col-span-3"
                placeholder="اختیاری؛ نمونه: ۴۰۹۶"
                disabled={mutation.isPending}
              />
            </div>
            <div className="grid grid-cols-4 items-center gap-4">
              <Label htmlFor="edit-context-window" className="text-right">
                پنجرهٔ زمینه
              </Label>
              <Input
                id="edit-context-window"
                type="number"
                value={contextWindow}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                  setContextWindow(e.target.value)
                }
                className="col-span-3"
                placeholder="اختیاری؛ نمونه: ۸۱۹۲"
                disabled={mutation.isPending}
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={handleClose}
              disabled={mutation.isPending}
            >
              لغو
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? "در حال به‌روزرسانی…" : "به‌روزرسانی مدل"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
