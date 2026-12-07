/**
 * A garage's address with its city, on one line: "12, Gandhi St, Adyar, Chennai".
 *
 * Garages often type the city into the address already, so joining the two
 * blindly showed it twice ("880, Reply Road, Shillong, Shillong", seen in the
 * simulator check, Dec 2026). The city is added only when the address does
 * not already end with it, case and spacing ignored.
 */
export function addressWithCity(address: string | null | undefined, city: string | null | undefined): string {
  const line = address?.trim() ?? ''
  const town = city?.trim() ?? ''
  if (!town) return line
  if (!line) return town
  const tail = line.toLowerCase().replace(/[\s,.]+$/, '')
  const name = town.toLowerCase()
  if (tail === name || tail.endsWith(`, ${name}`) || tail.endsWith(` ${name}`)) return line
  return `${line}, ${town}`
}
