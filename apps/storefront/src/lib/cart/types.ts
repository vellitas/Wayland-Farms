export type CartItem = {
  productId: string; // uuid — the authoritative key; price is re-validated server-side at checkout
  slug: string;
  name: string;
  imageUrl: string | null;
  priceCents: number; // display only
  qty: number;
};
