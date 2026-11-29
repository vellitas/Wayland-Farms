import Link from "next/link";
import { ImportWorkbench } from "@/app/admin/products/import-workbench";
import type { ProductInput } from "@/app/admin/actions";

export const dynamic = "force-dynamic";

const EMPTY: ProductInput = {
  name: "",
  slug: "",
  supplier: "Wayland Chiles",
  supplierUrl: "",
  sku: "",
  price: "",
  compareAt: "",
  cost: "",
  stock: "0",
  seedCount: "",
  weightGrams: "",
  enabled: true,
  featured: false,
  organic: false,
  shortDescription: "",
  description: "",
  daysToMaturity: "",
  sun: "",
  latinName: "",
  hardinessZones: "",
  seoTitle: "",
  seoDescription: "",
  imageUrl: "",
};

export default function NewProductPage() {
  return (
    <div>
      <Link href="/admin/products" className="text-sm text-stone hover:text-moss">← Products</Link>
      <h1 className="mt-2 font-display text-3xl font-semibold text-forest">New product</h1>
      <div className="mt-6">
        <ImportWorkbench base={EMPTY} />
      </div>
    </div>
  );
}
