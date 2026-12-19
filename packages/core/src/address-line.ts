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
  // A customer's saved address ends with its pincode ("…, Chennai, 600020"), so the city
  // is looked for before a trailing pincode too (B7).
  const tail = line
    .toLowerCase()
    .replace(/[\s,.]+$/, '')
    .replace(/[\s,.\-–]*\d{6}$/, '')
  const name = town.toLowerCase()
  if (tail === name || tail.endsWith(`, ${name}`) || tail.endsWith(` ${name}`)) return line
  // A trailing comma would make it "St,, Chennai".
  return `${line.replace(/[\s,]+$/, '')}, ${town}`
}

/**
 * The line with its 6-digit pincode, added only when the line does not already hold it:
 * a picked pin often fills the street with the pincode in it, and Profile showed it twice (B7).
 */
export function withPincode(line: string, pincode: string | null | undefined, separator = ', '): string {
  const pin = pincode?.trim() ?? ''
  const text = line.trim()
  if (!pin) return text
  if (!text) return pin
  const escaped = pin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  if (new RegExp(`(^|\\D)${escaped}(\\D|$)`).test(text)) return text
  return `${text.replace(/[\s,]+$/, '')}${separator}${pin}`
}
