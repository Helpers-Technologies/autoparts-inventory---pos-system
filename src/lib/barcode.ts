function ean13CheckDigit(firstTwelveDigits: string): number {
  const sum = Array.from(firstTwelveDigits).reduce(
    (total, digit, index) => total + Number(digit) * (index % 2 === 0 ? 1 : 3),
    0,
  );
  return (10 - sum % 10) % 10;
}

export function isValidEAN13(value: string): boolean {
  return /^\d{13}$/.test(value) && Number(value[12]) === ean13CheckDigit(value.slice(0, 12));
}

export function generateEAN13(usedBarcodes: ReadonlySet<string>): string {
  for (let attempt = 0; attempt < 50; attempt++) {
    const firstTwelveDigits = "200" + Array.from({ length: 9 }, () => Math.floor(Math.random() * 10)).join("");
    const barcode = firstTwelveDigits + ean13CheckDigit(firstTwelveDigits);
    if (!usedBarcodes.has(barcode)) return barcode;
  }
  return "";
}
