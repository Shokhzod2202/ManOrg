/**
 * Texts only the phone app has. Everything else comes from the website's dictionaries, so one
 * wording is changed in one place.
 */
export const OWN_TEXTS: Record<string, { ko: string; uz: string; ru: string }> = {
  'Allow the camera': {
    ko: '카메라 허용',
    uz: 'Kameraga ruxsat berish',
    ru: 'Разрешить камеру',
  },
  'Choose the screenshot': {
    ko: '스크린샷 선택',
    uz: 'Skrinshotni tanlash',
    ru: 'Выбрать скриншот',
  },
  'Find me': { ko: '내 위치', uz: 'Joylashuvim', ru: 'Где я' },
  'Get a message when it is approved?': {
    ko: '승인되면 알림을 받을까요?',
    uz: 'Tasdiqlanganda xabar olasizmi?',
    ru: 'Сообщить, когда подтвердят?',
  },
  'HayPay is locked': { ko: 'HayPay가 잠겨 있어요', uz: 'HayPay qulflangan', ru: 'HayPay закрыт' },
  'HayPay reads the barcode of what you pick up. It takes no pictures while scanning.': {
    ko: '집은 상품의 바코드를 HayPay가 읽습니다. 스캔 중에는 사진을 찍지 않습니다.',
    uz: 'HayPay siz olgan mahsulotning shtrix-kodini oʻqiydi. Skanerlashda rasm olinmaydi.',
    ru: 'HayPay считывает штрих-код взятого товара. При сканировании снимки не делаются.',
  },
  'It looks once when you open Scan or Map, never in the background, and keeps nothing.': {
    ko: '스캔이나 지도를 열 때 한 번만 확인하고, 백그라운드에서는 확인하지 않으며, 저장하지 않습니다.',
    uz: 'Skaner yoki Xarita ochilganda bir marta aniqlanadi, fonda aniqlanmaydi va saqlanmaydi.',
    ru: 'Определяется один раз, когда вы открываете сканер или карту; в фоне — никогда, и не сохраняется.',
  },
  'Let HayPay find the store you are in': {
    ko: '지금 있는 매장을 HayPay가 찾게 하기',
    uz: 'HayPay siz turgan doʻkonni topsin',
    ru: 'Пусть HayPay найдёт магазин, в котором вы находитесь',
  },
  'Lock HayPay': { ko: 'HayPay 잠금', uz: 'HayPayʼni qulflash', ru: 'Закрывать HayPay' },
  'Messages on this phone': {
    ko: '이 휴대폰으로 알림 받기',
    uz: 'Shu telefonga xabarlar',
    ru: 'Уведомления на этом телефоне',
  },
  'No connection. This is what it showed on {when}.': {
    ko: '연결이 없습니다. {when}에 표시된 내용입니다.',
    uz: 'Internet yoʻq. {when} dagi holati koʻrsatilgan.',
    ru: 'Нет связи. Показано, как было {when}.',
  },
  On: { ko: '켜짐', uz: 'Yoqilgan', ru: 'Включено' },
  'Open HayPay': { ko: 'HayPay 열기', uz: 'HayPayʼni ochish', ru: 'Открыть HayPay' },
  'Open phone settings': {
    ko: '휴대폰 설정 열기',
    uz: 'Telefon sozlamalarini ochish',
    ru: 'Открыть настройки телефона',
  },
  'Opens with your face, finger or phone code after 5 minutes away.': {
    ko: '5분 넘게 떠나 있으면 얼굴, 지문 또는 휴대폰 암호로 엽니다.',
    uz: '5 daqiqadan keyin yuz, barmoq izi yoki telefon kodi bilan ochiladi.',
    ru: 'После 5 минут отсутствия открывается по лицу, отпечатку или коду телефона.',
  },
  'PDF receipt': { ko: 'PDF 영수증', uz: 'PDF chek', ru: 'PDF-чек' },
  'Paying needs a connection, so the prices and stock are checked first.': {
    ko: '결제 전에 가격과 재고를 확인해야 하므로 인터넷 연결이 필요합니다.',
    uz: 'Toʻlashdan oldin narx va qoldiq tekshiriladi, shuning uchun internet kerak.',
    ru: 'Для оплаты нужна связь: сначала проверяются цены и наличие.',
  },
  Shopping: { ko: '쇼핑', uz: 'Xaridlar', ru: 'Покупки' },
  'Show all {n}': { ko: '{n}개 모두 보기', uz: 'Hammasi ({n})', ru: 'Показать все ({n})' },
  'Show less': { ko: '접기', uz: 'Kamroq koʻrsatish', ru: 'Свернуть' },
  'Then you can put the phone away. Only about your own shopping, never ads.': {
    ko: '그동안 휴대폰을 넣어 두셔도 됩니다. 내 쇼핑에 관한 알림만 오고 광고는 없습니다.',
    uz: 'Shunda telefonni olib qoʻysangiz boʻladi. Faqat xaridlaringiz haqida, reklama yoʻq.',
    ru: 'Тогда телефон можно убрать. Только о ваших покупках, без рекламы.',
  },
  'This phone': { ko: '이 휴대폰', uz: 'Shu telefon', ru: 'Этот телефон' },
  'Turn on': { ko: '켜기', uz: 'Yoqish', ru: 'Включить' },
  'Use my location': {
    ko: '내 위치 사용',
    uz: 'Joylashuvimdan foydalanish',
    ru: 'Определить моё место',
  },
  'Yes, tell me': { ko: '네, 알려 주세요', uz: 'Ha, xabar bering', ru: 'Да, сообщить' },
  '{name} waited too long for a connection. Scan it again.': {
    ko: '{name}: 연결을 너무 오래 기다렸습니다. 다시 스캔하세요.',
    uz: '{name} internetni juda uzoq kutdi. Uni qayta skanerlang.',
    ru: '{name}: связи не было слишком долго. Отсканируйте ещё раз.',
  },
};
