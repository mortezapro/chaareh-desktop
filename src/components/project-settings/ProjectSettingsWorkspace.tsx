import type { ReactNode } from "react";
import {
  CalendarDays,
  ChevronLeft,
  CircleDot,
  Cloud,
  Code2,
  Database,
  Folder,
  FolderOpen,
  LayoutDashboard,
  MessageCircle,
  MoreVertical,
  Pencil,
  Plug,
  Rocket,
  Settings2,
  Star,
  Trash2,
} from "lucide-react";
import { GitHubConnector } from "@/components/GitHubConnector";
import { GithubCollaboratorManager } from "@/components/GithubCollaboratorManager";
import { ProjectIntegrations } from "@/components/project-integrations/ProjectIntegrations";
import { ProjectDeployment } from "@/components/project-settings/ProjectDeployment";
import { ProjectThemeSettings } from "@/components/project-settings/ProjectThemeSettings";
import { ProjectDatabaseSettings } from "@/components/preview_panel/ProjectDatabaseSettings";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { ipc } from "@/ipc/types";

const PROJECT_PUBLISHING_AVAILABLE = false;

type ProjectSummary = {
  id: number;
  name: string;
  path: string;
  resolvedPath?: string | null;
  createdAt: unknown;
  updatedAt: unknown;
  isFavorite: boolean;
  collectionId?: number | null;
  githubOrg?: string | null;
  githubRepo?: string | null;
  databaseProvider?: "sqlite" | "mysql" | "postgres" | null;
};

type Props = {
  project: ProjectSummary;
  collectionName?: string | null;
  screenshotUrl?: string | null;
  screenshotLoadFailed: boolean;
  isOpeningChat: boolean;
  chatsLoading: boolean;
  isFavoriteLoading: boolean;
  initialSection?: "overview" | "integrations" | "delivery";
  onScreenshotError: () => void;
  onOpenChat: () => void;
  onToggleFavorite: () => void;
  onRename: () => void;
  onRenameFolder: () => void;
  onChangeLocation: () => void;
  onCopy: () => void;
  onDelete: () => void;
  onEditCollection: () => void;
  onRemoveCollection: () => void;
  footer?: ReactNode;
};

function formatDate(value: unknown) {
  const date = new Date(String(value));
  return Number.isNaN(date.getTime())
    ? String(value)
    : new Intl.DateTimeFormat("fa-IR", { dateStyle: "medium" }).format(date);
}

function Metric({
  icon,
  label,
  value,
}: {
  icon: ReactNode;
  label: string;
  value: string;
}) {
  return (
    <div className="flex min-w-0 items-center gap-3 rounded-xl border border-border/70 bg-background/70 px-4 py-3">
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/8 text-primary">
        {icon}
      </span>
      <div className="min-w-0">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="truncate text-sm font-medium">{value}</p>
      </div>
    </div>
  );
}

function SectionHeading({
  icon,
  title,
  description,
}: {
  icon: ReactNode;
  title: string;
  description: string;
}) {
  return (
    <div className="mb-5 flex items-start gap-3">
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/8 text-primary">
        {icon}
      </span>
      <div>
        <h2 className="font-semibold tracking-tight">{title}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{description}</p>
      </div>
    </div>
  );
}

export function ProjectSettingsWorkspace(props: Props) {
  const { project } = props;
  const projectPath = project.resolvedPath || project.path;
  const hasGitHub = Boolean(project.githubOrg && project.githubRepo);
  const databaseLabel =
    project.databaseProvider ?? "SQLite / MySQL / PostgreSQL";
  return (
    <div className="space-y-5" dir="rtl">
      <header className="overflow-hidden rounded-2xl border bg-card shadow-sm">
        <div className="relative bg-gradient-to-l from-primary/12 via-primary/5 to-transparent px-5 py-5 sm:px-7">
          <div className="flex items-start justify-between gap-4">
            <div className="flex min-w-0 items-center gap-4">
              <div className="grid size-14 shrink-0 place-items-center rounded-2xl bg-primary text-primary-foreground shadow-sm">
                <Code2 className="size-7" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h1 className="truncate text-2xl font-bold tracking-tight">
                    {project.name}
                  </h1>
                  <span className="inline-flex items-center gap-1 rounded-full border bg-background/80 px-2 py-1 text-xs text-muted-foreground">
                    <CircleDot className="size-3 text-emerald-500" />
                    پروژه محلی
                  </span>
                </div>
                <p
                  className="mt-1 max-w-2xl truncate text-sm text-muted-foreground"
                  dir="ltr"
                >
                  {projectPath}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1" dir="ltr">
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={props.onToggleFavorite}
                      disabled={props.isFavoriteLoading}
                      data-testid="favorite-button"
                    />
                  }
                >
                  <Star
                    className={
                      project.isFavorite
                        ? "fill-amber-400 text-amber-500"
                        : "text-muted-foreground"
                    }
                  />
                </TooltipTrigger>
                <TooltipContent>
                  {project.isFavorite
                    ? "حذف از علاقه‌مندی‌ها"
                    : "افزودن به علاقه‌مندی‌ها"}
                </TooltipContent>
              </Tooltip>
              <Button
                variant="ghost"
                size="icon"
                onClick={props.onRename}
                aria-label="تغییر نام پروژه"
                data-testid="app-details-rename-app-button"
              >
                <Pencil />
              </Button>
              <Popover>
                <PopoverTrigger
                  className="inline-flex size-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                  aria-label="عملیات بیشتر"
                  data-testid="app-details-more-options-button"
                >
                  <MoreVertical className="size-4" />
                </PopoverTrigger>
                <PopoverContent className="w-52 p-2" align="end" dir="rtl">
                  <div className="grid gap-1">
                    <Button
                      variant="ghost"
                      className="justify-start"
                      onClick={props.onRenameFolder}
                    >
                      <Folder className="size-4" />
                      تغییر نام پوشه
                    </Button>
                    <Button
                      variant="ghost"
                      className="justify-start"
                      onClick={props.onChangeLocation}
                    >
                      <FolderOpen className="size-4" />
                      انتقال پوشه
                    </Button>
                    <Button
                      variant="ghost"
                      className="justify-start"
                      onClick={props.onCopy}
                    >
                      <Cloud className="size-4" />
                      ایجاد نسخه‌ی کپی
                    </Button>
                    <Button
                      variant="ghost"
                      className="justify-start text-destructive hover:text-destructive"
                      onClick={props.onDelete}
                    >
                      <Trash2 className="size-4" />
                      حذف پروژه
                    </Button>
                  </div>
                </PopoverContent>
              </Popover>
            </div>
          </div>
          <div className="mt-5 flex flex-wrap gap-2">
            <Button
              onClick={props.onOpenChat}
              disabled={props.chatsLoading || props.isOpeningChat}
              className="gap-2"
            >
              <MessageCircle className="size-4" />
              باز کردن در گفت‌وگو
            </Button>
            <Button
              variant="outline"
              className="gap-2 bg-background/70"
              onClick={() => ipc.system.showItemInFolder(projectPath)}
            >
              <FolderOpen className="size-4" />
              نمایش پوشه
            </Button>
          </div>
        </div>
      </header>

      <Tabs
        defaultValue={
          props.initialSection === "delivery" && !PROJECT_PUBLISHING_AVAILABLE
            ? "overview"
            : (props.initialSection ?? "overview")
        }
        className="gap-4"
      >
        <TabsList
          className="h-auto w-full justify-start gap-1 overflow-x-auto rounded-xl border bg-card p-1.5 shadow-xs scrollbar-on-hover"
          dir="rtl"
        >
          <TabsTrigger
            value="overview"
            className="min-h-10 gap-2 rounded-lg px-4"
          >
            <LayoutDashboard className="size-4" />
            نمای کلی
          </TabsTrigger>
          <TabsTrigger
            value="integrations"
            className="min-h-10 gap-2 rounded-lg px-4"
          >
            <Plug className="size-4" />
            اتصال‌ها
          </TabsTrigger>
          <TabsTrigger
            value="delivery"
            disabled={!PROJECT_PUBLISHING_AVAILABLE}
            className="min-h-10 gap-2 rounded-lg px-4 data-disabled:cursor-not-allowed data-disabled:opacity-50"
          >
            <Rocket className="size-4" />
            انتشار و نگهداری (به زودی)
          </TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Metric
              icon={<CalendarDays className="size-4" />}
              label="ایجاد پروژه"
              value={formatDate(project.createdAt)}
            />
            <Metric
              icon={<Settings2 className="size-4" />}
              label="آخرین تغییر"
              value={formatDate(project.updatedAt)}
            />
            <Metric
              icon={<Folder className="size-4" />}
              label="گروه پروژه"
              value={props.collectionName || "بدون گروه"}
            />
            <Metric
              icon={<Database className="size-4" />}
              label="پایگاه‌داده"
              value={databaseLabel}
            />
          </div>
          <div className="grid items-start gap-5 xl:grid-cols-2">
            <Card className="min-w-0 overflow-hidden">
              <CardHeader className="pb-3">
                <CardTitle className="text-base">آخرین پیش‌نمایش</CardTitle>
              </CardHeader>
              <CardContent>
                {props.screenshotUrl && !props.screenshotLoadFailed ? (
                  <button
                    type="button"
                    onClick={props.onOpenChat}
                    disabled={props.chatsLoading || props.isOpeningChat}
                    aria-label={`باز کردن ${project.name} در گفت‌وگو`}
                    data-testid="app-details-screenshot-open-in-chat"
                    className="group relative block aspect-video w-full overflow-hidden rounded-xl border bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <img
                      src={props.screenshotUrl}
                      alt={`پیش‌نمایش ${project.name}`}
                      onError={props.onScreenshotError}
                      className="size-full object-contain transition-transform duration-300 group-hover:scale-[1.015]"
                    />
                    <span className="absolute inset-x-3 bottom-3 flex items-center justify-between rounded-lg bg-background/90 px-3 py-2 text-sm font-medium opacity-0 shadow-sm backdrop-blur-sm transition-opacity group-hover:opacity-100">
                      باز کردن در گفت‌وگو
                      <ChevronLeft className="size-4" />
                    </span>
                  </button>
                ) : (
                  <div className="grid aspect-video place-items-center rounded-xl border border-dashed bg-muted/30 text-center">
                    <div>
                      <LayoutDashboard className="mx-auto mb-2 size-7 text-muted-foreground" />
                      <p className="text-sm font-medium">
                        هنوز پیش‌نمایشی ثبت نشده است
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        پروژه را در گفت‌وگو اجرا کنید.
                      </p>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
            <Card className="min-w-0" role="region" aria-label="مدیریت پروژه">
              <CardHeader>
                <CardTitle className="text-base">مدیریت پروژه</CardTitle>
                <p className="text-sm leading-6 text-muted-foreground">
                  پروژه را برای مرتب‌سازی فهرست برنامه‌ها در یک گروه قرار دهید.
                  گروه‌بندی محل فایل‌های پروژه را تغییر نمی‌دهد.
                </p>
              </CardHeader>
              <CardContent className="space-y-4">
                <Button
                  variant="outline"
                  className="h-auto min-h-12 w-full justify-between gap-3 whitespace-normal py-3 text-start"
                  onClick={props.onEditCollection}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <Folder className="size-4" />
                    {props.collectionName || "افزودن به گروه پروژه‌ها"}
                  </span>
                  <ChevronLeft className="size-4 text-muted-foreground" />
                </Button>
                {project.collectionId != null && (
                  <Button
                    variant="ghost"
                    className="w-full justify-start text-muted-foreground hover:text-destructive"
                    onClick={props.onRemoveCollection}
                    data-testid="app-details-remove-collection-button"
                  >
                    <Trash2 className="size-4" />
                    حذف از گروه
                  </Button>
                )}
                <div className="rounded-xl border bg-muted/30 p-4">
                  <p className="text-xs text-muted-foreground">مسیر پروژه</p>
                  <p className="mt-2 break-all text-sm leading-6" dir="ltr">
                    {projectPath}
                  </p>
                </div>
              </CardContent>
            </Card>
          </div>
          <Card
            className="min-w-0 overflow-hidden"
            role="region"
            aria-label="تنظیمات طراحی پروژه"
          >
            <CardContent className="p-5 sm:p-6">
              <ProjectThemeSettings appId={project.id} />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="integrations" className="space-y-6">
          <section>
            <SectionHeading
              icon={<Code2 className="size-5" />}
              title="مخزن و همکاری"
              description="کد پروژه، شاخه‌ها و همکاران را از یک محل مدیریت کنید."
            />
            <div className="rounded-2xl border bg-card p-4 shadow-xs">
              <GitHubConnector appId={project.id} folderName={project.path} />
              {hasGitHub && (
                <div className="mt-4 border-t pt-4">
                  <GithubCollaboratorManager appId={project.id} />
                </div>
              )}
            </div>
          </section>
          <section>
            <SectionHeading
              icon={<Database className="size-5" />}
              title="داده و احراز هویت"
              description="پایگاه‌داده‌ی پروژه و سرویس‌های سمت سرور را متصل کنید."
            />
            <ProjectDatabaseSettings key={project.id} appId={project.id} />
          </section>
          <section>
            <SectionHeading
              icon={<Plug className="size-5" />}
              title="سرویس‌های محصول"
              description="پرداخت و پیام‌رسانی را بدون قرار دادن کلیدها در سورس پروژه فعال کنید."
            />
            <ProjectIntegrations appId={project.id} />
          </section>
        </TabsContent>

        <TabsContent value="delivery" className="space-y-6">
          <section>
            <SectionHeading
              icon={<Cloud className="size-5" />}
              title="انتشار ابری"
              description="اتصال امن به لیارا یا ابر آروان، تنظیم دامنه و انتشار کنترل‌شده پروژه."
            />
            {PROJECT_PUBLISHING_AVAILABLE && (
              <ProjectDeployment appId={project.id} />
            )}
          </section>
        </TabsContent>
      </Tabs>
      {props.footer}
    </div>
  );
}
