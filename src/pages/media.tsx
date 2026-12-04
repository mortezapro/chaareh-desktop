import { useState } from "react";
import { useAppMediaFiles } from "@/hooks/useAppMediaFiles";
import { useLoadApps } from "@/hooks/useLoadApps";
import { Image, ImagePlus, Loader2 } from "lucide-react";
import { CharehAppMediaFolder } from "@/components/charehAppMediaFolder";
import { LibrarySearchBar } from "@/components/LibrarySearchBar";
import { Button } from "@/components/ui/button";
import { ImageGeneratorDialog } from "@/components/ImageGeneratorDialog";
import { ImageGenerationProgressButton } from "@/components/ImageGenerationProgressButton";
import { filterMediaAppsByQuery } from "@/lib/mediaUtils";
import { useTranslation } from "react-i18next";

export default function MediaPage() {
  const { t } = useTranslation("home");
  const {
    mediaApps,
    isLoading,
    renameMediaFile,
    deleteMediaFile,
    moveMediaFile,
    isMutatingMedia,
  } = useAppMediaFiles();
  const { apps: allApps } = useLoadApps();
  const [searchQuery, setSearchQuery] = useState("");
  const [imageGeneratorOpen, setImageGeneratorOpen] = useState(false);

  const filteredMediaApps = filterMediaAppsByQuery(mediaApps, searchQuery);

  return (
    <div className="w-full px-4 py-6 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-6xl">
        <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h1 className="flex items-center text-2xl font-bold sm:text-3xl">
            <Image className="me-2 h-7 w-7 sm:h-8 sm:w-8" />
            {t("pages.library.media")}
          </h1>
          <div className="flex items-center gap-2">
            <ImageGenerationProgressButton />
            <Button onClick={() => setImageGeneratorOpen(true)}>
              <ImagePlus className="me-2 h-4 w-4" />
              {t("pages.library.generateImage")}
            </Button>
          </div>
        </div>

        <LibrarySearchBar
          value={searchQuery}
          onChange={setSearchQuery}
          placeholder={t("pages.library.searchImages")}
        />

        {isLoading ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : filteredMediaApps.length === 0 ? (
          <div className="text-muted-foreground text-center py-12">
            {searchQuery
              ? t("pages.library.noResults")
              : t("pages.library.noMediaDescription")}
          </div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fit,minmax(280px,1fr))] gap-4">
            {filteredMediaApps.map((app) => (
              <CharehAppMediaFolder
                key={`media-${app.appId}`}
                appId={app.appId}
                appPath={app.appPath}
                appName={app.appName}
                files={app.files}
                allApps={allApps}
                onRenameMediaFile={renameMediaFile}
                onDeleteMediaFile={deleteMediaFile}
                onMoveMediaFile={moveMediaFile}
                isMutatingMedia={isMutatingMedia}
                searchQuery={searchQuery}
              />
            ))}
          </div>
        )}
      </div>

      <ImageGeneratorDialog
        open={imageGeneratorOpen}
        onOpenChange={setImageGeneratorOpen}
      />
    </div>
  );
}
