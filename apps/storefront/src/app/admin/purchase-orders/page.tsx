import { getPurchaseOrders } from "@/lib/purchase-orders";
import { getVendors, getProductsLite } from "@/lib/sourcing";
import { PurchaseOrdersManager } from "./purchase-orders-manager";

export const dynamic = "force-dynamic";

export default async function PurchaseOrdersPage() {
  const [orders, vendors, products] = await Promise.all([
    getPurchaseOrders(), getVendors(), getProductsLite(),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl font-semibold text-forest">Purchase orders</h1>
        <p className="mt-1 max-w-prose text-sm text-stone">
          Seed you have bought from a vendor. While an order is on the way, its varieties are held
          out of the buy plan so you are not told to buy them twice. When the seed arrives, mark it
          received and turn each line into packet stock.
        </p>
      </div>
      <PurchaseOrdersManager
        orders={orders}
        vendors={vendors.map((v) => ({ id: v.id, name: v.name }))}
        products={products}
      />
    </div>
  );
}
