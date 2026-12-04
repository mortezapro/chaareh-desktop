import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AlertCircle,
  ChevronsDownUp,
  ChevronsUpDown,
  Edit2,
  EllipsisVertical,
  GitBranch,
  GitMerge,
  GitPullRequestArrow,
  MoreHorizontal,
  Network,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { useGithubBranchInventory } from "@/github_ops/useGithubBranchInventory";
import { useGithubOps } from "@/github_ops/useGithubOps";
import { cn } from "@/lib/utils";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

interface BranchManagerProps {
  appId: number;
}

export function GithubBranchManager({ appId }: BranchManagerProps) {
  const { t } = useTranslation(["home", "common"]);
  const { data, isFetching, refetch } = useGithubBranchInventory(appId);
  const { projection, send } = useGithubOps(appId);
  const {
    capabilities: {
      canConfirmBlockedSwitch,
      canDismissBlockedSwitch,
      canMutateBranches,
      canSwitchBranches,
    },
    completedOperation,
    conflicts,
    isCreatingBranch,
    isDeletingBranch,
    isMergingBranch,
    isOperationInFlight,
    isPulling,
    isRenamingBranch,
    isSwitchingBranch,
    switchBlocked,
  } = projection;

  const branches = data?.branches ?? [];
  const currentBranch = data?.currentBranch ?? null;

  const [newBranchName, setNewBranchName] = useState("");
  const [sourceBranch, setSourceBranch] = useState("");
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [branchToDelete, setBranchToDelete] = useState<string | null>(null);
  const [branchToRename, setBranchToRename] = useState<string | null>(null);
  const [renameBranchName, setRenameBranchName] = useState("");
  const [branchToMerge, setBranchToMerge] = useState<string | null>(null);
  const [isExpanded, setIsExpanded] = useState(false);

  useEffect(() => {
    if (conflicts.length > 0) {
      setBranchToMerge(null);
    }

    switch (completedOperation) {
      case "create-branch":
        setNewBranchName("");
        setSourceBranch("");
        setShowCreateDialog(false);
        break;
      case "rename-branch":
        setBranchToRename(null);
        setRenameBranchName("");
        break;
      case "merge":
        setBranchToMerge(null);
        break;
      case "delete-branch":
        setBranchToDelete(null);
        break;
    }
  }, [completedOperation, conflicts]);

  const handleCreateBranch = () => {
    const name = newBranchName.trim();
    if (!name) return;
    send({
      type: "OP_REQUESTED",
      op: {
        type: "create-branch",
        name,
        from: sourceBranch || undefined,
        thenSwitch: true,
      },
    });
  };

  const handleRenameBranch = () => {
    const newName = renameBranchName.trim();
    if (!branchToRename || !newName) return;
    send({
      type: "OP_REQUESTED",
      op: {
        type: "rename-branch",
        oldBranch: branchToRename,
        newBranch: newName,
      },
    });
  };

  const handleMergeBranch = () => {
    if (!branchToMerge) return;
    send({
      type: "OP_REQUESTED",
      op: { type: "merge", branch: branchToMerge },
    });
  };

  const handleDeleteBranch = () => {
    if (!branchToDelete) return;
    send({
      type: "OP_REQUESTED",
      op: { type: "delete-branch", branch: branchToDelete },
    });
  };

  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <Select
          value={currentBranch || ""}
          onValueChange={(branch) => {
            if (branch && branch !== currentBranch) {
              send({
                type: "OP_REQUESTED",
                op: { type: "switch", branch },
              });
            }
          }}
          disabled={!canSwitchBranches || isFetching}
        >
          <SelectTrigger
            className="w-full"
            aria-label={
              isSwitchingBranch
                ? t("integrations.githubBranch.selectBranch")
                : t("integrations.githubBranch.selectBranch")
            }
            data-testid="branch-select-trigger"
          >
            <SelectValue
              placeholder={t("integrations.githubBranch.selectBranch")}
            />
          </SelectTrigger>
          <SelectContent>
            {branches.map((branch) => (
              <SelectItem key={branch} value={branch} aria-label={branch}>
                <Network className="h-4 w-4 text-gray-500" />
                <span className="font-medium text-sm">
                  {t("integrations.githubBranch.branchLabel")}
                </span>
                <span
                  data-testid="current-branch-display"
                  className="font-mono text-sm bg-gray-100 dark:bg-gray-800 px-2 py-0.5 rounded"
                >
                  {branch}
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <DropdownMenu>
          <Tooltip>
            <TooltipTrigger
              render={
                <DropdownMenuTrigger
                  className={cn(
                    buttonVariants({ variant: "outline", size: "icon" }),
                  )}
                  disabled={!canMutateBranches}
                  aria-label={t("integrations.githubBranch.branches")}
                  data-testid="branch-actions-menu-trigger"
                />
              }
            >
              <EllipsisVertical className="h-4 w-4" />
            </TooltipTrigger>
            <TooltipContent>
              {t("integrations.githubBranch.branches")}
            </TooltipContent>
          </Tooltip>
          <DropdownMenuContent align="end">
            <DropdownMenuItem
              onClick={() => setShowCreateDialog(true)}
              disabled={!canMutateBranches}
              data-testid="create-branch-trigger"
            >
              <Plus className="mr-2 h-4 w-4" />
              {t("integrations.githubBranch.createNewBranch")}
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => void refetch()}
              disabled={!canMutateBranches || isFetching}
              data-testid="refresh-branches-button"
            >
              <RefreshCw
                className={`mr-2 h-4 w-4 ${isFetching ? "animate-spin" : ""}`}
              />
              {t("integrations.githubBranch.refreshBranches")}
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() =>
                send({ type: "OP_REQUESTED", op: { type: "pull" } })
              }
              disabled={!canMutateBranches}
              data-testid="git-pull-button"
            >
              <GitPullRequestArrow
                className={`mr-2 h-4 w-4 ${isPulling ? "animate-spin" : ""}`}
              />
              {t("integrations.githubBranch.gitPull")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <Dialog open={showCreateDialog} onOpenChange={setShowCreateDialog}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                {t("integrations.githubBranch.createBranchTitle")}
              </DialogTitle>
              <DialogDescription>
                {t("integrations.githubBranch.createBranchDescription")}
              </DialogDescription>
            </DialogHeader>
            <div className="py-4 space-y-4">
              <div>
                <Label htmlFor="branch-name">
                  {t("integrations.githubBranch.branchName")}
                </Label>
                <Input
                  id="branch-name"
                  value={newBranchName}
                  onChange={(event) => setNewBranchName(event.target.value)}
                  placeholder={t(
                    "integrations.githubBranch.branchNamePlaceholder",
                  )}
                  className="mt-2"
                  data-testid="new-branch-name-input"
                />
              </div>
              <div>
                <Label htmlFor="source-branch">
                  {t("integrations.githubBranch.sourceBranch")}
                </Label>
                <Select
                  value={sourceBranch}
                  onValueChange={(value) => setSourceBranch(value ?? "")}
                >
                  <SelectTrigger
                    className="mt-2"
                    data-testid="source-branch-select-trigger"
                  >
                    <SelectValue
                      placeholder={t(
                        "integrations.githubBranch.sourceBranchPlaceholder",
                      )}
                    />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="HEAD">
                      {t("integrations.github.headCurrent")}
                    </SelectItem>
                    {branches.map((branch) => (
                      <SelectItem key={branch} value={branch}>
                        {branch}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => setShowCreateDialog(false)}
              >
                {t("common:cancel")}
              </Button>
              <Button
                onClick={handleCreateBranch}
                disabled={!canMutateBranches || !newBranchName.trim()}
                data-testid="create-branch-submit-button"
              >
                {isCreatingBranch
                  ? t("common:creating")
                  : t("integrations.githubBranch.createBranch")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      <Dialog
        open={!!branchToRename}
        onOpenChange={(open) => !open && setBranchToRename(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {t("integrations.githubBranch.renameBranch")}
            </DialogTitle>
            <DialogDescription>
              {t("integrations.githubBranch.renameBranchDescription", {
                name: branchToRename,
              })}
            </DialogDescription>
          </DialogHeader>
          <div className="py-4">
            <Label htmlFor="rename-branch-name">
              {t("integrations.githubBranch.newName")}
            </Label>
            <Input
              id="rename-branch-name"
              value={renameBranchName}
              onChange={(event) => setRenameBranchName(event.target.value)}
              placeholder={branchToRename || ""}
              className="mt-2"
              data-testid="rename-branch-input"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBranchToRename(null)}>
              {t("common:cancel")}
            </Button>
            <Button
              onClick={handleRenameBranch}
              disabled={!canMutateBranches || !renameBranchName.trim()}
              data-testid="rename-branch-submit-button"
            >
              {isRenamingBranch
                ? t("common:updating")
                : t("integrations.githubBranch.rename")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!branchToMerge}
        onOpenChange={(open) => !open && setBranchToMerge(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {t("integrations.githubBranch.mergeBranch")}
            </DialogTitle>
            <DialogDescription>
              {t("integrations.githubBranch.mergeBranchConfirmation", {
                source: branchToMerge,
                target: currentBranch,
              })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBranchToMerge(null)}>
              {t("common:cancel")}
            </Button>
            <Button
              onClick={handleMergeBranch}
              disabled={!canMutateBranches}
              data-testid="merge-branch-submit-button"
            >
              {isMergingBranch
                ? t("integrations.githubBranch.merging")
                : t("integrations.githubBranch.merge")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={!!branchToDelete}
        onOpenChange={(open) => !open && setBranchToDelete(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("integrations.githubBranch.deleteBranch")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t("integrations.githubBranch.deleteBranchConfirmation", {
                name: branchToDelete,
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={!canMutateBranches}>
              {t("common:cancel")}
            </AlertDialogCancel>
            <Button
              onClick={handleDeleteBranch}
              disabled={!canMutateBranches}
              variant="destructive"
            >
              {isDeletingBranch
                ? t("common:deleting")
                : t("integrations.githubBranch.deleteBranch")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={switchBlocked !== null}
        onOpenChange={(open) => {
          if (!open) send({ type: "BLOCKED_DISMISSED" });
        }}
      >
        <AlertDialogContent className="max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-yellow-100 dark:bg-yellow-900/30">
                <AlertCircle className="h-5 w-5 text-yellow-600 dark:text-yellow-400" />
              </span>
              <span className="flex flex-col">
                <span className="text-base font-semibold">
                  {switchBlocked?.blockingOp === "merge"
                    ? t("integrations.githubBranch.mergeInProgress")
                    : t("integrations.githubBranch.rebaseInProgress")}
                </span>
                <span className="text-sm text-muted-foreground font-normal">
                  {t("integrations.githubBranch.abortAction")}
                </span>
              </span>
            </AlertDialogTitle>
            <AlertDialogDescription
              render={<div />}
              className="mt-4 space-y-4 text-sm"
            >
              <p className="text-foreground">
                {t("integrations.githubBranch.operationInProgress", {
                  type: switchBlocked?.blockingOp ?? "",
                })}{" "}
                <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">
                  {switchBlocked?.target}
                </span>{" "}
              </p>
              {switchBlocked?.hasConflicts && (
                <div className="rounded-md border border-red-200 bg-red-50 p-3 text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-400">
                  <p className="font-medium">
                    {t("integrations.githubBranch.unresolvedConflicts")}
                  </p>
                  <p className="mt-1 text-xs">
                    {t("integrations.githubBranch.abortWarning")}
                  </p>
                </div>
              )}
              <p className="text-muted-foreground">
                {t("integrations.githubBranch.abortConfirmation", {
                  type: switchBlocked?.blockingOp ?? "",
                })}
              </p>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mt-6 gap-2">
            <AlertDialogCancel
              disabled={!canDismissBlockedSwitch || isOperationInFlight}
              data-testid="abort-confirmation-cancel"
            >
              {t("integrations.githubBranch.keepWorking")}
            </AlertDialogCancel>
            <Button
              onClick={() => send({ type: "ABORT_AND_SWITCH_CONFIRMED" })}
              disabled={!canConfirmBlockedSwitch || isOperationInFlight}
              className="bg-red-600 text-white hover:bg-red-700 focus:ring-red-600"
              data-testid="abort-confirmation-proceed"
            >
              {t("integrations.githubBranch.abortAndSwitch", {
                type:
                  switchBlocked?.blockingOp === "merge"
                    ? t("integrations.githubBranch.merge")
                    : t("integrations.githubBranch.rebase"),
              })}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Card className="transition-all duration-200">
        <CardHeader
          className="p-2 cursor-pointer"
          onClick={() => setIsExpanded((expanded) => !expanded)}
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <GitBranch className="w-5 h-5" />
              <div>
                <CardTitle className="text-sm" data-testid="branches-header">
                  {t("integrations.githubBranch.branches")}
                </CardTitle>
                <CardDescription className="text-xs">
                  {t("integrations.githubBranch.branchesDescription")}
                </CardDescription>
              </div>
            </div>
            {isExpanded ? (
              <ChevronsDownUp className="w-5 h-5 text-gray-500" />
            ) : (
              <ChevronsUpDown className="w-5 h-5 text-gray-500" />
            )}
          </div>
        </CardHeader>
        <div
          className={`overflow-hidden transition-[max-height,opacity] duration-200 ease-in-out ${
            isExpanded ? "max-h-[2000px] opacity-100" : "max-h-0 opacity-0"
          }`}
        >
          <CardContent className="space-y-4 pt-0">
            {branches.length > 1 && (
              <div className="mt-2">
                <div className="space-y-1 max-h-40 overflow-y-auto border rounded-md p-2">
                  {branches.map((branch) => (
                    <div
                      key={branch}
                      className="flex items-center justify-between text-sm py-1 px-2 hover:bg-gray-50 dark:hover:bg-gray-800 rounded"
                      data-testid={`branch-item-${branch}`}
                    >
                      <span
                        className={
                          branch === currentBranch
                            ? "font-bold text-blue-600"
                            : ""
                        }
                      >
                        {branch}
                      </span>
                      {branch !== currentBranch && (
                        <DropdownMenu
                          onOpenChange={(open) => {
                            if (open) setIsExpanded(true);
                          }}
                        >
                          <DropdownMenuTrigger
                            className="inline-flex items-center justify-center whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 hover:bg-accent hover:text-accent-foreground h-6 w-6"
                            disabled={!canMutateBranches}
                            data-testid={`branch-actions-${branch}`}
                          >
                            <MoreHorizontal className="h-4 w-4" />
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem
                              onClick={() => setBranchToMerge(branch)}
                              disabled={!canMutateBranches}
                              data-testid="merge-branch-menu-item"
                            >
                              <GitMerge className="mr-2 h-4 w-4" />
                              Merge into {currentBranch}
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => {
                                setBranchToRename(branch);
                                setRenameBranchName(branch);
                              }}
                              disabled={!canMutateBranches}
                              data-testid="rename-branch-menu-item"
                            >
                              <Edit2 className="mr-2 h-4 w-4" />
                              Rename
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              className="text-red-600"
                              onClick={() => setBranchToDelete(branch)}
                              disabled={!canMutateBranches}
                              data-testid="delete-branch-menu-item"
                            >
                              <Trash2 className="mr-2 h-4 w-4" />
                              Delete
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </div>
      </Card>
    </div>
  );
}
