import type { Locale } from './i18n';

/**
 * Decided 2026-12-29 (owner, native apps plan): the public page both app stores ask for: what
 * HayPay keeps, for how long, who sees it, and that the location is not kept. Every sentence says
 * what the code does; when the code changes, the sentence changes with it.
 */
export interface PrivacyText {
  title: string;
  intro: string;
  sections: { title: string; points: string[] }[];
  updated: string;
  contact: string;
}
export const PRIVACY_DATE = '2026-12-29';

export const PRIVACY: Record<Locale, PrivacyText> = {
  en: {
    title: 'Privacy policy',
    intro:
      'This is what HayPay (haydar.store/client and the HayPay app, by HAYDAR SYSTEMS) keeps about you, why, and for how long. HayPay has no ads, does not follow you across other apps or websites, and sells nothing about you.',
    sections: [
      {
        title: 'Your account',
        points: [
          'Your name, mobile number, language, and your email if you give one. Your password is kept only in a scrambled form nobody can read back.',
          'The name your bank shows on your transfers, so the store can match your payment.',
        ],
      },
      {
        title: 'Your shopping',
        points: [
          'The stores you joined, when you last visited, your basket, purchases, coupons, points, refund requests (with the bank account you give for the money back) and your messages with a store.',
          'The transfer screenshot or receipt you add. It is private: only you and the store you paid can open it.',
          'A store you join sees your name, your mobile number and what you did in that store, nothing from other stores.',
        ],
      },
      {
        title: 'Camera, location and messages',
        points: [
          'The camera reads barcodes and QR codes. If a store does not know a barcode, the code is sent to that store so it can add the product. On the website, a picture of the barcode may be sent with it; the app never sends one.',
          'Your location is read once when you open Scan or Map, to find the store you are in, and when you tap Near me or Find me. It is never read in the background, and the place itself is not kept. Only which store you were in, and when, is kept.',
          'If you allow messages, an address for this phone is kept, so you hear about your payment, coupon, refund or a store’s answer. It is removed when you sign out.',
        ],
      },
      {
        title: 'On your phone',
        points: [
          'The app keeps an encrypted copy of your lists so they open without a signal. Copies older than 7 days are not shown, and signing out removes them.',
          'Face ID, fingerprint or phone code: the phone checks it itself and only tells the app yes or no.',
        ],
      },
      {
        title: 'Others who help',
        points: [
          'Messages to the app travel through Expo and then Apple or Google. If you connect Telegram, they also go through Telegram.',
          'The map pictures come from OpenFreeMap. KakaoMap or Naver Map opens only when you tap Directions.',
          'You pay from your own bank app. HayPay never sees your card, bank password or balance.',
        ],
      },
      {
        title: 'How long, and your choices',
        points: [
          'Your account is kept until you delete it. You can do that yourself any time in Settings → Delete my account, in the app or on the website. Your name, email, mobile number and picture are erased at once.',
          'Payment and purchase records and messages stay with the store as its business records, without your account.',
          'Reports of unknown barcodes lose their pictures and times after 90 quiet days at most.',
          'You can see and change your details in Settings, leave a store, and turn off the camera, location and messages in your phone’s settings. Prices can be checked without an account.',
        ],
      },
    ],
    updated: 'Last changed {date}. If something important changes, this page says so first.',
    contact: 'Questions about your data: {contact}',
  },
  ko: {
    title: '개인정보 처리방침',
    intro:
      'HayPay(haydar.store/client 및 HayPay 앱, HAYDAR SYSTEMS 제공)가 어떤 정보를 왜, 얼마나 보관하는지 설명합니다. HayPay에는 광고가 없고, 다른 앱이나 웹사이트에서의 활동을 추적하지 않으며, 회원님의 정보를 판매하지 않습니다.',
    sections: [
      {
        title: '계정',
        points: [
          '이름, 휴대폰 번호, 언어, 그리고 입력하신 경우 이메일. 비밀번호는 아무도 되돌려 읽을 수 없는 암호화된 형태로만 보관합니다.',
          '은행 이체에 표시되는 이름. 매장이 입금을 확인하는 데 씁니다.',
        ],
      },
      {
        title: '쇼핑',
        points: [
          '가입한 매장, 마지막 방문 시각, 장바구니, 구매 내역, 쿠폰, 포인트, 환불 요청(환불받을 계좌 포함), 매장과 주고받은 메시지.',
          '추가하신 이체 스크린샷이나 영수증. 비공개이며 본인과 결제한 매장만 열 수 있습니다.',
          '가입한 매장은 이름, 휴대폰 번호와 그 매장에서의 내역만 볼 수 있으며, 다른 매장의 내역은 볼 수 없습니다.',
        ],
      },
      {
        title: '카메라, 위치, 알림',
        points: [
          '카메라는 바코드와 QR 코드를 읽습니다. 매장에 등록되지 않은 바코드는 상품을 추가할 수 있도록 그 매장에 번호가 전달됩니다. 웹사이트에서는 바코드 사진이 함께 전달될 수 있으며, 앱은 사진을 보내지 않습니다.',
          '위치는 스캔이나 지도를 열 때 지금 있는 매장을 찾기 위해 한 번, 그리고 내 주변이나 내 위치를 누를 때 확인합니다. 백그라운드에서는 확인하지 않으며 위치 자체는 저장하지 않습니다. 어느 매장에 언제 있었는지만 저장합니다.',
          '알림을 허용하면 결제, 쿠폰, 환불, 매장 답변을 알려 드리기 위해 이 휴대폰의 알림 주소를 보관합니다. 로그아웃하면 삭제됩니다.',
        ],
      },
      {
        title: '휴대폰에 저장되는 것',
        points: [
          '앱은 연결이 없어도 목록을 열 수 있도록 암호화된 사본을 보관합니다. 7일이 지난 사본은 표시하지 않으며, 로그아웃하면 삭제됩니다.',
          '얼굴, 지문, 휴대폰 암호는 휴대폰이 직접 확인하고 앱에는 맞는지 여부만 알려 줍니다.',
        ],
      },
      {
        title: '함께 쓰는 서비스',
        points: [
          '앱 알림은 Expo와 Apple 또는 Google을 거쳐 전달됩니다. 텔레그램을 연결하면 텔레그램으로도 전달됩니다.',
          '지도 그림은 OpenFreeMap에서 가져옵니다. 카카오맵이나 네이버 지도는 길찾기를 누를 때만 열립니다.',
          '결제는 회원님의 은행 앱에서 합니다. HayPay는 카드, 은행 비밀번호, 잔액을 볼 수 없습니다.',
        ],
      },
      {
        title: '보관 기간과 선택',
        points: [
          '계정은 삭제하실 때까지 보관합니다. 앱이나 웹사이트의 설정 → 내 계정 삭제에서 언제든 직접 삭제할 수 있으며, 이름, 이메일, 휴대폰 번호, 사진은 바로 지워집니다.',
          '결제와 구매 기록, 메시지는 계정 정보 없이 매장의 업무 기록으로 남습니다.',
          '등록되지 않은 바코드 신고의 사진과 시각은 늦어도 90일 동안 새 스캔이 없으면 삭제됩니다.',
          '설정에서 정보를 보고 바꾸거나 매장에서 나갈 수 있고, 휴대폰 설정에서 카메라, 위치, 알림을 끌 수 있습니다. 가격 확인은 계정 없이도 가능합니다.',
        ],
      },
    ],
    updated: '마지막 변경 {date}. 중요한 내용이 바뀌면 이 페이지에 먼저 알립니다.',
    contact: '개인정보 문의: {contact}',
  },
  uz: {
    title: 'Maxfiylik siyosati',
    intro:
      'HayPay (haydar.store/client va HayPay ilovasi, HAYDAR SYSTEMS) siz haqingizda nimani, nima uchun va qancha vaqt saqlashi shu yerda yozilgan. HayPayʼda reklama yoʻq, sizni boshqa ilova va saytlarda kuzatmaydi va maʼlumotingizni sotmaydi.',
    sections: [
      {
        title: 'Hisobingiz',
        points: [
          'Ismingiz, mobil raqamingiz, tilingiz va bergan boʻlsangiz emailingiz. Parol faqat hech kim qayta oʻqiy olmaydigan shifrlangan koʻrinishda saqlanadi.',
          'Bank oʻtkazmangizda koʻrinadigan ism: doʻkon toʻlovingizni topishi uchun.',
        ],
      },
      {
        title: 'Xaridlaringiz',
        points: [
          'Qoʻshilgan doʻkonlaringiz, oxirgi tashrif vaqti, savat, xaridlar, kuponlar, ballar, pulni qaytarish soʻrovlari (bergan hisob raqamingiz bilan) va doʻkon bilan yozishmalar.',
          'Siz qoʻshgan oʻtkazma skrinshoti yoki cheki. U yopiq: faqat siz va toʻlov qilgan doʻkoningiz ocha oladi.',
          'Siz qoʻshilgan doʻkon ismingiz, mobil raqamingiz va faqat oʻzidagi harakatlaringizni koʻradi, boshqa doʻkonlardagisini koʻrmaydi.',
        ],
      },
      {
        title: 'Kamera, joylashuv va xabarlar',
        points: [
          'Kamera shtrix-kod va QR kodni oʻqiydi. Doʻkonda yoʻq kod mahsulot qoʻshilishi uchun shu doʻkonga yuboriladi. Saytda kodning rasmi ham yuborilishi mumkin, ilova esa rasm yubormaydi.',
          'Joylashuv Skaner yoki Xarita ochilganda qaysi doʻkonda ekaningizni topish uchun bir marta, shuningdek “Yaqinimda” yoki “Joylashuvim” bosilganda aniqlanadi. U fonda aniqlanmaydi va joyning oʻzi saqlanmaydi. Faqat qaysi doʻkonda va qachon boʻlganingiz saqlanadi.',
          'Xabarlarga ruxsat bersangiz, toʻlov, kupon, pul qaytarish yoki doʻkon javobi haqida bildirish uchun telefoningizning xabar manzili saqlanadi. Hisobdan chiqsangiz, oʻchiriladi.',
        ],
      },
      {
        title: 'Telefoningizda',
        points: [
          'Internet boʻlmaganda ham ochilishi uchun ilova roʻyxatlaringizning shifrlangan nusxasini saqlaydi. 7 kundan eski nusxa koʻrsatilmaydi, hisobdan chiqsangiz nusxalar oʻchiriladi.',
          'Yuz, barmoq izi yoki telefon kodini telefonning oʻzi tekshiradi va ilovaga faqat “ha” yoki “yoʻq” deydi.',
        ],
      },
      {
        title: 'Yordam beradigan xizmatlar',
        points: [
          'Ilova xabarlari Expo, soʻng Apple yoki Google orqali boradi. Telegram ulansa, Telegram orqali ham boradi.',
          'Xarita rasmlari OpenFreeMapʼdan olinadi. KakaoMap yoki Naver Map faqat yoʻnalishni bosganingizda ochiladi.',
          'Siz oʻz bank ilovangizdan toʻlaysiz. HayPay karta, bank paroli yoki balansingizni koʻrmaydi.',
        ],
      },
      {
        title: 'Qancha vaqt va tanlovlaringiz',
        points: [
          'Hisobingiz uni oʻchirguningizcha saqlanadi. Uni istalgan vaqtda ilova yoki saytda Sozlamalar → Hisobimni oʻchirish orqali oʻzingiz oʻchirasiz. Ism, email, mobil raqam va rasm darhol oʻchiriladi.',
          'Toʻlov va xarid yozuvlari hamda xabarlar hisobingizsiz, doʻkonning ish hujjati sifatida qoladi.',
          'Nomaʼlum kod haqidagi rasm va vaqtlar u 90 kun skanerlanmasa, eng kechi bilan oʻchiriladi.',
          'Sozlamalarda maʼlumotingizni koʻrib oʻzgartirishingiz, doʻkondan chiqishingiz, telefon sozlamalarida kamera, joylashuv va xabarlarni oʻchirishingiz mumkin. Narxlarni hisobsiz ham koʻrsa boʻladi.',
        ],
      },
    ],
    updated: 'Oxirgi oʻzgarish: {date}. Muhim narsa oʻzgarsa, avval shu sahifada yoziladi.',
    contact: 'Maʼlumotlaringiz boʻyicha savollar: {contact}',
  },
  ru: {
    title: 'Политика конфиденциальности',
    intro:
      'Здесь написано, что HayPay (haydar.store/client и приложение HayPay, HAYDAR SYSTEMS) хранит о вас, зачем и как долго. В HayPay нет рекламы, он не следит за вами в других приложениях и на сайтах и ничего о вас не продаёт.',
    sections: [
      {
        title: 'Ваш аккаунт',
        points: [
          'Имя, номер мобильного, язык и почта, если вы её указали. Пароль хранится только в зашифрованном виде, прочитать его нельзя.',
          'Имя, которое ваш банк показывает в переводах, чтобы магазин нашёл ваш платёж.',
        ],
      },
      {
        title: 'Ваши покупки',
        points: [
          'Магазины, к которым вы присоединились, время последнего визита, корзина, покупки, купоны, баллы, запросы на возврат (со счётом, который вы указали) и переписка с магазином.',
          'Скриншот или чек перевода, который вы добавили. Он закрыт: открыть его можете только вы и магазин, которому вы платили.',
          'Магазин, к которому вы присоединились, видит ваше имя, номер мобильного и то, что вы делали в нём, но ничего из других магазинов.',
        ],
      },
      {
        title: 'Камера, место и сообщения',
        points: [
          'Камера читает штрих-коды и QR-коды. Если магазин не знает код, этот код отправляется магазину, чтобы он добавил товар. На сайте вместе с ним может быть отправлен снимок кода; приложение снимков не отправляет.',
          'Место определяется один раз, когда вы открываете сканер или карту, чтобы найти магазин, в котором вы находитесь, и когда вы нажимаете «Рядом со мной» или «Где я». В фоне оно не определяется, и само место не сохраняется. Сохраняется только, в каком магазине вы были и когда.',
          'Если вы разрешили уведомления, хранится адрес этого телефона для сообщений об оплате, купоне, возврате или ответе магазина. При выходе из аккаунта он удаляется.',
        ],
      },
      {
        title: 'На вашем телефоне',
        points: [
          'Приложение хранит зашифрованную копию ваших списков, чтобы они открывались без связи. Копии старше 7 дней не показываются, при выходе они удаляются.',
          'Лицо, отпечаток или код телефона проверяет сам телефон и сообщает приложению только «да» или «нет».',
        ],
      },
      {
        title: 'Кто помогает',
        points: [
          'Уведомления приложения идут через Expo, затем через Apple или Google. Если вы подключили Telegram, они идут и через Telegram.',
          'Картинки карты приходят из OpenFreeMap. KakaoMap или Naver Map открывается, только когда вы нажимаете «Как добраться».',
          'Вы платите в приложении своего банка. HayPay не видит карту, пароль банка и остаток на счёте.',
        ],
      },
      {
        title: 'Как долго и что вы можете сделать',
        points: [
          'Аккаунт хранится, пока вы его не удалите. Это можно сделать самому в любое время: «Настройки» → «Удалить мой аккаунт», в приложении или на сайте. Имя, почта, номер и фото стираются сразу.',
          'Записи об оплатах и покупках и сообщения остаются у магазина как его рабочие документы, без вашего аккаунта.',
          'Снимки и время сканирования неизвестных кодов удаляются не позже чем через 90 дней, если код больше не сканировали.',
          'В настройках можно посмотреть и изменить свои данные и выйти из магазина, а в настройках телефона — отключить камеру, место и уведомления. Цены можно смотреть без аккаунта.',
        ],
      },
    ],
    updated:
      'Последнее изменение: {date}. Если изменится что-то важное, сначала это появится здесь.',
    contact: 'Вопросы о ваших данных: {contact}',
  },
};
