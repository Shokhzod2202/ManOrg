/** The mobile number typed on Create account, offered again when a store account starts shopping. */
let phone = '';
export const rememberPhone = (p: string): void => void (phone = p);
export const rememberedPhone = (): string => phone;
