/** "41-92" -> its shooting percentage (the number worth comparing); "11" -> 11; "–" -> null. */
export function statNumber(value) {
  const text = String(value ?? '').trim();
  const shooting = /^(\d+)-(\d+)$/.exec(text);
  if (shooting) return Number(shooting[2]) ? Number(shooting[1]) / Number(shooting[2]) : 0;
  const number = parseFloat(text);
  return Number.isFinite(number) ? number : null;
}
