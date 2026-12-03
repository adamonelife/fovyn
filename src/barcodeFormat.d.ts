export const barcodeFormats: string[];
export function isValidGtin(code: unknown): boolean;
export function expandUpce(code: unknown): string | null;
export function normaliseBarcode(raw: unknown, format?: string): string | null;
