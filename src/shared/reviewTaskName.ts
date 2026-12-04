export function reviewTaskName(count: number): string {
  return `بررسی تغییرات ${new Intl.NumberFormat("fa-IR").format(count)} فایل`;
}

export function localizedReviewTaskName(name: string): string {
  const match = name.match(/^Review (\d+) changed files?$/);
  return match ? reviewTaskName(Number(match[1])) : name;
}
