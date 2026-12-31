// Parses a numeric id from the address. Returns undefined when it is not a whole number,
// so that the caller can answer 404 the same way as for an unknown id.
export function parseId(param: string | string[] | undefined): number | undefined {
  return typeof param === 'string' && /^\d+$/.test(param) ? Number(param) : undefined;
}
