import { useState } from "react";
import { useSetAtom } from "jotai";
import { ListChecks } from "lucide-react";
import { DropdownMenuCheckboxItem } from "@/components/ui/dropdown-menu";
import { useChatMode } from "@/hooks/useChatMode";
import { hasManuallySelectedChatModeAtom } from "@/atoms/chatAtoms";
import { showError } from "@/lib/toast";

export function HomePlanModeMenuItem() {
  const { selectedMode, setChatMode, settings } = useChatMode(null);
  const setManuallySelected = useSetAtom(hasManuallySelectedChatModeAtom);
  const [isSaving, setIsSaving] = useState(false);

  return (
    <DropdownMenuCheckboxItem
      checked={selectedMode === "plan"}
      disabled={!settings || isSaving}
      onCheckedChange={async (checked) => {
        if (!settings || isSaving) return;
        setIsSaving(true);
        try {
          await setChatMode(checked ? "plan" : "local-agent");
          setManuallySelected(true);
        } catch (error) {
          showError(error);
        } finally {
          setIsSaving(false);
        }
      }}
    >
      <ListChecks className="size-4" />
      حالت برنامه‌ریزی
    </DropdownMenuCheckboxItem>
  );
}
