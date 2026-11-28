declare module "zipcodes" {
  export function lookup(
    zip: string | number,
  ): { zip: string; city: string; state: string; country: string } | undefined;
  const zipcodes: { lookup: typeof lookup };
  export default zipcodes;
}
