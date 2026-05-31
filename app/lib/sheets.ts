const SHEET_ID = "1JWGeRk03XZvUWYhNOY4yf7inO4YYudc9shFyC1mIvUE";
const CSV_URL = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq?tqx=out:csv`;

export interface Variant {
  name: string;
  description: string;
  price: number;
  image?: string;
}

export interface Product {
  id: string;
  name: string;
  description: string;
  price: number;
  category: string;
  image: string;
  variants: Variant[];
  featured: boolean;
}

function driveImageUrl(url: string): string {
  if (!url) return "";
  const cleaned = url.replace(/\\_/g, "_");
  const fileMatch = cleaned.match(/\/d\/([^/]+)/);
  if (fileMatch) return `https://drive.google.com/thumbnail?id=${fileMatch[1]}&sz=w800`;
  const ucMatch = cleaned.match(/[?&]id=([^&]+)/);
  if (ucMatch) return `https://drive.google.com/thumbnail?id=${ucMatch[1]}&sz=w800`;
  return cleaned;
}

function parseCSV(text: string): string[][] {
  const rows: string[][] = [];
  let current = "";
  let inQuotes = false;
  let row: string[] = [];

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (inQuotes) {
      if (char === '"' && text[i + 1] === '"') {
        current += '"';
        i++;
      } else if (char === '"') {
        inQuotes = false;
      } else {
        current += char;
      }
    } else {
      if (char === '"') {
        inQuotes = true;
      } else if (char === ",") {
        row.push(current);
        current = "";
      } else if (char === "\n" || (char === "\r" && text[i + 1] === "\n")) {
        row.push(current);
        current = "";
        if (row.some((c) => c.trim())) rows.push(row);
        row = [];
        if (char === "\r") i++;
      } else if (char === "\r") {
        row.push(current);
        current = "";
        if (row.some((c) => c.trim())) rows.push(row);
        row = [];
      } else {
        current += char;
      }
    }
  }
  if (current || row.length) {
    row.push(current);
    if (row.some((c) => c.trim())) rows.push(row);
  }
  return rows;
}

function parseVariants(raw: string): Variant[] {
  if (!raw || !raw.includes("|")) return [];
  return raw
    .split(";")
    .map((segment) => {
      const parts = segment.split("|");
      const name = parts[0]?.trim() || "";
      const description = parts[1]?.trim() || "";
      const price = parseInt(parts[2]) || 0;
      const imageRaw = parts[3]?.trim() || "";
      return {
        name,
        description,
        price,
        ...(imageRaw ? { image: driveImageUrl(imageRaw) } : {}),
      };
    })
    .filter((v) => v.name);
}

type FieldType = "url" | "variants" | "boolean" | "category" | "empty";

function classifyField(value: string): FieldType {
  const v = value.trim();
  if (!v) return "empty";
  if (v.toUpperCase() === "TRUE" || v.toUpperCase() === "FALSE") return "boolean";
  if (v.includes("|")) return "variants";
  if (v.startsWith("http")) return "url";
  return "category";
}

function parseRow(fields: string[]): Product | null {
  if (fields.length < 4) return null;

  const id = fields[0]?.trim();
  const name = fields[1]?.trim();
  const description = fields[2]?.trim();
  const price = parseInt(fields[3]) || 0;

  if (!id || !name || id === "id") return null;

  let category = "";
  let imageRaw = "";
  let variantsRaw = "";
  let featured = false;

  for (let i = 4; i < fields.length; i++) {
    const val = fields[i]?.trim();
    if (!val) continue;
    const type = classifyField(val);
    switch (type) {
      case "category":
        category = val;
        break;
      case "url":
        imageRaw = val;
        break;
      case "variants":
        variantsRaw = val;
        break;
      case "boolean":
        featured = val.toUpperCase() === "TRUE";
        break;
    }
  }

  const variants = parseVariants(variantsRaw);

  if (!imageRaw && variants.length > 0) {
    const firstWithImage = variants.find((v) => v.image);
    if (firstWithImage) imageRaw = firstWithImage.image!;
  }

  return {
    id,
    name,
    description,
    price,
    category,
    image: imageRaw.startsWith("http") ? driveImageUrl(imageRaw) : imageRaw,
    variants,
    featured,
  };
}

export async function fetchProducts(): Promise<Product[]> {
  const res = await fetch(CSV_URL, { next: { revalidate: 60 } });

  if (!res.ok) {
    throw new Error(`Google Sheets fetch failed: ${res.status}`);
  }

  const text = await res.text();
  const rows = parseCSV(text);

  if (rows.length < 2) return [];

  const products: Product[] = [];
  for (let i = 1; i < rows.length; i++) {
    const product = parseRow(rows[i]);
    if (product) products.push(product);
  }

  return products;
}
