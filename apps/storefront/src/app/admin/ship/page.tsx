import { ShipForm } from "./ship-form";

export const dynamic = "force-dynamic";

export default function ShipPage() {
  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <h1 className="font-display text-3xl font-semibold text-forest">Ship a package</h1>
        <p className="mt-1 max-w-prose text-sm text-stone">
          Buy USPS postage for anything that isn&rsquo;t a store order, promo mail, samples, returns.
          First-Class Mail for a flat large envelope, or USPS Ground Advantage for a parcel. Print the
          4&times;6 label and, if you like, book the cost to your Schedule F expenses.
        </p>
      </div>
      <ShipForm />
    </div>
  );
}
