/** A Korean mobile number as 010-1234-5678. */
export function phoneText(phone: string) {
  const local = phone.replace(/^\+82/, '0').replace(/\D/g, '');
  return /^01\d{9}$/.test(local)
    ? `${local.slice(0, 3)}-${local.slice(3, 7)}-${local.slice(7)}`
    : phone.replace(/^\+82/, '0');
}
