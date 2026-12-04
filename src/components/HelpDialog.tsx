import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { BookOpenIcon, MessageSquare, Send } from "lucide-react";
import { useAtom } from "jotai";
import { helpDialogAtom } from "@/atoms/helpDialogAtom";
import { ipc } from "@/ipc/types";

export function HelpDialog() {
  const [state, setState] = useAtom(helpDialogAtom);
  return (
    <Dialog open={state.open} onOpenChange={(open) => setState({ open })}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>به کمک نیاز دارید؟</DialogTitle>
          <DialogDescription>
            راهنما را بخوانید یا با پشتیبانی چاره در ارتباط باشید.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <Button
            variant="outline"
            onClick={() =>
              void ipc.system.openExternalUrl("https://www.chaareh.com/docs")
            }
          >
            <BookOpenIcon className="size-4" />
            باز کردن مستندات
          </Button>
          <Button
            variant="outline"
            onClick={() =>
              void ipc.system.openExternalUrl(
                "https://panel.chaareh.com/support",
              )
            }
          >
            <MessageSquare className="size-4" />
            ثبت درخواست پشتیبانی
          </Button>
          <Button
            variant="outline"
            onClick={() =>
              void ipc.system.openExternalUrl("https://t.me/mortezagoodarzi1")
            }
          >
            <Send className="size-4" />
            ارتباط در تلگرام
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
