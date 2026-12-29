export const CELLPHONE_DETAILS_COLUMNS =
  "imei, secondary_imei, imei_letter_text, brand_model, color";

export type EmployeeCellphoneDetails = {
  imei: string | null;
  secondary_imei: string | null;
  imei_letter_text: string | null;
  brand_model: string | null;
  color: string | null;
};

export type CellphoneFields = {
  imei: string;
  phoneBrand: string;
  phoneColor: string;
};

export const emptyCellphoneFields: CellphoneFields = {
  imei: "",
  phoneBrand: "",
  phoneColor: "",
};

const clean = (value: unknown): string =>
  typeof value === "string" ? value.trim() : "";

// An IMEI is 15 digits including its Luhn check digit.
export const isValidImei = (value: string): boolean => {
  if (!/^\d{15}$/.test(value) || /^(\d)\1{14}$/.test(value)) return false;
  const checksum = [...value].reduce((sum, digit, index) => {
    const product = Number(digit) * (index % 2 === 0 ? 1 : 2);
    return sum + (product > 9 ? product - 9 : product);
  }, 0);
  return checksum % 10 === 0;
};

// Preserve the notation in approved letters, including optional two-digit
// software-version suffixes and a second independent IMEI.
const imeiToken = "\\d{15}(?:\\s*\\/\\s*\\d{2})?";
const imeiLetterPattern = new RegExp(
  "^" + imeiToken + "(?:(?:\\s*[-–—,;/|]\\s*|\\s+y\\s+|\\s+)" + imeiToken + ")?$",
  "i"
);

export const parseImeiLetterText = (value: unknown): string[] | null => {
  const text = clean(value);
  if (!imeiLetterPattern.test(text)) return null;
  const numbers = text.match(/\d{15}/g) || [];
  return numbers.length > 0 &&
    numbers.every(isValidImei) &&
    new Set(numbers).size === numbers.length
    ? numbers
    : null;
};

export const cellphoneFieldsFromDetails = (
  details: EmployeeCellphoneDetails | null | undefined
): CellphoneFields => {
  if (!details) return { ...emptyCellphoneFields };

  const primary = clean(details.imei);
  const secondary = clean(details.secondary_imei);
  const letterText = clean(details.imei_letter_text);
  const expected = secondary ? [primary, secondary] : [primary];
  const validCanonical =
    expected.every(isValidImei) && new Set(expected).size === expected.length;
  const parsed = parseImeiLetterText(letterText);
  const exactNotation =
    parsed !== null &&
    parsed.length === expected.length &&
    parsed.every((imei, index) => imei === expected[index]);

  // A partial or inconsistent entry must never be promoted to a valid IMEI.
  // When no special notation is stored, the complete canonical IDs suffice.
  const imei = !validCanonical
    ? ""
    : letterText
      ? exactNotation ? letterText : ""
      : expected.join(" / ");

  return {
    imei,
    phoneBrand: clean(details.brand_model),
    phoneColor: clean(details.color),
  };
};

export const resolveCellphoneFields = (
  input: Partial<CellphoneFields>,
  details?: EmployeeCellphoneDetails | null
): CellphoneFields => {
  const saved = cellphoneFieldsFromDetails(details);
  return {
    imei: clean(input.imei) || saved.imei,
    phoneBrand: clean(input.phoneBrand) || saved.phoneBrand,
    phoneColor: clean(input.phoneColor) || saved.phoneColor,
  };
};

export const missingCellphoneFields = (fields: CellphoneFields): string[] => {
  const missing: string[] = [];
  if (!parseImeiLetterText(fields.imei)) missing.push("IMEI válido");
  if (!clean(fields.phoneBrand)) missing.push("Marca/modelo");
  if (!clean(fields.phoneColor)) missing.push("Color");
  return missing;
};
