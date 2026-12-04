import {
  SCROLL_RESTORE_MAX_FRAMES,
  SCROLL_RESTORE_STABILIZATION_FRAMES,
} from "./constants";
export function getMessagesScrollViewport(): HTMLElement | null {
  const wrapper = document.querySelector<HTMLElement>(
    '[data-testid="messages-list"]',
  );
  return (
    wrapper?.querySelector<HTMLElement>("[data-virtuoso-scroller]") ?? wrapper
  );
}

export function restoreLocalStorageSnapshot(
  key: string,
  value: string | null,
): void {
  if (value === null) {
    window.localStorage.removeItem(key);
  } else {
    window.localStorage.setItem(key, value);
  }
  if (window.localStorage.getItem(key) !== value) {
    throw new Error("Failed to durably restore chat tab session storage");
  }
}

export function restoreMessagesScrollTop(
  scrollTop: number,
  shouldContinue: () => boolean,
): void {
  let remainingFrames = SCROLL_RESTORE_MAX_FRAMES;
  let stableFrames = 0;
  const apply = () => {
    if (!shouldContinue()) return;
    const viewport = getMessagesScrollViewport();
    if (viewport) {
      viewport.scrollTop = scrollTop;
      if (
        scrollTop === 0 ||
        viewport.scrollHeight >= scrollTop + viewport.clientHeight
      ) {
        stableFrames += 1;
        if (stableFrames >= SCROLL_RESTORE_STABILIZATION_FRAMES) return;
      } else {
        stableFrames = 0;
      }
    }
    remainingFrames -= 1;
    if (remainingFrames > 0) requestAnimationFrame(apply);
  };
  requestAnimationFrame(apply);
}
