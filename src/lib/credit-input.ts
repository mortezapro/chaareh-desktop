// Keep both typed amounts and percentages exact until the final display value.
export function parseCreditInput(input: string): string | null {
  const value = input
    .trim()
    .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .replace(/٫/g, ".");
  if (!/^(0|[1-9]\d{0,12})(\.\d{1,6})?$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  const amount = BigInt(whole) * 1000000n + BigInt(fraction.padEnd(6, "0"));
  return amount > 0n && amount <= 9223372036854775807n
    ? amount.toString()
    : null;
}

export function creditInputValue(microcredits: string): string {
  const value = BigInt(microcredits);
  const fraction = (value % 1000000n)
    .toString()
    .padStart(6, "0")
    .replace(/0+$/, "");
  return `${value / 1000000n}${fraction ? `.${fraction}` : ""}`;
}

export function creditPercent(amount: string, limit: string): number {
  if (BigInt(limit) <= 0n) return 0;
  const percent = (BigInt(amount) * 100n) / BigInt(limit);
  return Number(percent > 100n ? 100n : percent);
}
