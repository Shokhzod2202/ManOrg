import type { Locale } from './i18n';

/**
 * Decided 2026-12-30 (owner, native apps plan): the public page both app stores ask for, for the
 * people who work with HAYDAR SYSTEMS. Shoppers have their own page (/client/privacy). Every sentence
 * says what the code does; when the code changes, the sentence changes with it.
 */
export interface PrivacyText {
  title: string;
  intro: string;
  sections: { title: string; points: string[] }[];
  updated: string;
  contact: string;
  haypay: string;
}
export const PRIVACY_DATE = '2026-12-30';

export const PRIVACY: Record<Locale, PrivacyText> = {
  en: {
    title: 'Privacy policy',
    intro:
      'This is what HAYDAR SYSTEMS (the website haydar.store and the app for stores, distributors and producers) keeps about you, why, and for how long. There are no ads, you are not followed across other apps or websites, and nothing about you is sold.',
    sections: [
      {
        title: 'Your account',
        points: [
          'Your name, email, language, your picture if you add one, and your mobile number if you add one. Your password is kept only in a scrambled form nobody can read back.',
          'The organizations you work in, your role there, and which organization you used last.',
        ],
      },
      {
        title: 'Your work',
        points: [
          'What you do in an organization belongs to that organization: orders, deliveries, stock, payments, messages, tasks and the photos you take for them, output, shifts, pay and advances. Its admins see it, and other members see what their role allows.',
          'A supplier and a store that work together see their shared orders, deliveries, payments, documents and messages. Other organizations never see them.',
          'Changes to important records are kept with the time and the name of the person who made them, so mistakes can be found.',
        ],
      },
      {
        title: 'Camera, location and messages',
        points: [
          'The camera reads barcodes and takes task photos. A photo is sent only when you take it for a task, or take or choose it for a product, a message or a payment.',
          'If your workplace checks where shifts start, your location is read once when you start, resume or end one, and compared with the workplace. Only whether you were there is kept, not the place itself. The map reads it when you tap Near me. If you turn on the arrival reminder in the app, your phone itself watches for your workplace, also while the app is closed, and tells the app only that you came. That is never sent as a place or kept.',
          'If you allow messages, an address for this phone is kept, so you hear about orders, payments, tasks and chats. It is removed when you sign out.',
        ],
      },
      {
        title: 'On your phone',
        points: [
          'The app keeps an encrypted copy of the lists you open, and work that waits for a signal. Both are erased when you sign out or lose access.',
          'Face ID, fingerprint or phone code: the phone checks it itself and only tells the app yes or no.',
        ],
      },
      {
        title: 'Others who help',
        points: [
          'Messages to the app travel through Expo and then Apple or Google. If you or your organization connect Telegram, they also go through Telegram.',
          'Map pictures come from OpenFreeMap.',
          'If an admin connects an AI assistant such as Claude or ChatGPT, it can read and do what that admin can, until the connection is ended in Settings. What it reads is then handled by that assistant’s company.',
        ],
      },
      {
        title: 'How long, and your choices',
        points: [
          'Your account is kept until you delete it. You can do that yourself any time in Settings → Delete my account, in the app or on the website. Your name, email, mobile number and picture are erased at once.',
          'Payment, order and shift records stay with the organization as its business records. For shifts and pay it keeps the name it knew you by.',
          'The app remembers choices you repeat, such as a report period, to open on them. You can see them, switch this off or clear them in Settings.',
          'You can see and change your details in Settings, leave an organization, and turn off the camera, location and messages in your phone’s settings.',
        ],
      },
    ],
    updated: 'Last changed {date}. If something important changes, this page says so first.',
    contact: 'Questions about your data: {contact}',
    haypay: 'Shopping with HayPay has its own page.',
  },
  ko: {
    title: '개인정보 처리방침',
    intro:
      'HAYDAR SYSTEMS(웹사이트 haydar.store와 매장, 유통업체, 생산업체용 앱)가 어떤 정보를 왜, 얼마나 보관하는지 설명합니다. 광고가 없고, 다른 앱이나 웹사이트에서의 활동을 추적하지 않으며, 회원님의 정보를 판매하지 않습니다.',
    sections: [
      {
        title: '계정',
        points: [
          '이름, 이메일, 언어, 그리고 추가하신 경우 사진과 휴대폰 번호. 비밀번호는 아무도 되돌려 읽을 수 없는 암호화된 형태로만 보관합니다.',
          '소속된 조직과 그곳에서의 역할, 마지막으로 사용한 조직.',
        ],
      },
      {
        title: '업무 기록',
        points: [
          '조직에서 하신 일은 그 조직의 기록입니다. 주문, 배송, 재고, 결제, 메시지, 업무와 업무 사진, 생산량, 근무, 급여와 가불이 포함됩니다. 관리자가 볼 수 있고, 다른 구성원은 역할이 허용하는 만큼 봅니다.',
          '함께 거래하는 공급업체와 매장은 서로의 주문, 배송, 결제, 문서, 메시지를 봅니다. 다른 조직은 볼 수 없습니다.',
          '중요한 기록을 바꾸면 실수를 찾을 수 있도록 시각과 바꾼 사람의 이름을 함께 보관합니다.',
        ],
      },
      {
        title: '카메라, 위치, 알림',
        points: [
          '카메라는 바코드를 읽고 업무 사진을 찍습니다. 사진은 업무를 위해 직접 찍었거나, 상품, 메시지, 결제를 위해 직접 찍거나 고른 것만 전송됩니다.',
          '근무 시작 위치를 확인하는 직장이라면 근무를 시작, 재개, 종료할 때 위치를 한 번 확인해 직장 위치와 비교합니다. 그곳에 있었는지만 저장하고 위치 자체는 저장하지 않습니다. 지도에서는 내 주변을 누를 때 확인합니다. 앱에서 도착 알림을 켜면 앱이 닫혀 있어도 휴대폰이 직접 직장 도착을 감지하고 앱에는 도착했다는 것만 알려 줍니다. 위치로 전송하거나 저장하지 않습니다.',
          '알림을 허용하면 주문, 결제, 업무, 채팅을 알려 드리기 위해 이 휴대폰의 알림 주소를 보관합니다. 로그아웃하면 삭제됩니다.',
        ],
      },
      {
        title: '휴대폰에 저장되는 것',
        points: [
          '앱은 열어 본 목록의 암호화된 사본과 연결을 기다리는 작업을 보관합니다. 로그아웃하거나 접근 권한이 없어지면 모두 삭제됩니다.',
          '얼굴, 지문, 휴대폰 암호는 휴대폰이 직접 확인하고 앱에는 맞는지 여부만 알려 줍니다.',
        ],
      },
      {
        title: '함께 쓰는 서비스',
        points: [
          '앱 알림은 Expo와 Apple 또는 Google을 거쳐 전달됩니다. 본인이나 조직이 텔레그램을 연결하면 텔레그램으로도 전달됩니다.',
          '지도 그림은 OpenFreeMap에서 가져옵니다.',
          '관리자가 Claude나 ChatGPT 같은 AI 비서를 연결하면, 설정에서 연결을 끊을 때까지 그 관리자가 할 수 있는 일을 읽고 처리할 수 있습니다. 비서가 읽은 내용은 해당 회사가 처리합니다.',
        ],
      },
      {
        title: '보관 기간과 선택',
        points: [
          '계정은 삭제하실 때까지 보관합니다. 앱이나 웹사이트의 설정 → 내 계정 삭제에서 언제든 직접 삭제할 수 있으며, 이름, 이메일, 휴대폰 번호, 사진은 바로 지워집니다.',
          '결제, 주문, 근무 기록은 조직의 업무 기록으로 남습니다. 근무와 급여 기록에는 조직이 알던 이름이 남습니다.',
          '앱은 보고서 기간처럼 자주 고르시는 선택을 기억해 그대로 엽니다. 설정에서 확인하고 끄거나 지울 수 있습니다.',
          '설정에서 정보를 보고 바꾸거나 조직에서 나갈 수 있고, 휴대폰 설정에서 카메라, 위치, 알림을 끌 수 있습니다.',
        ],
      },
    ],
    updated: '마지막 변경 {date}. 중요한 내용이 바뀌면 이 페이지에 먼저 알립니다.',
    contact: '개인정보 문의: {contact}',
    haypay: 'HayPay 쇼핑에 대한 안내는 별도 페이지에 있습니다.',
  },
  uz: {
    title: 'Maxfiylik siyosati',
    intro:
      'HAYDAR SYSTEMS (haydar.store sayti hamda doʻkonlar, distribyutorlar va ishlab chiqaruvchilar ilovasi) siz haqingizda nimani, nima uchun va qancha vaqt saqlashi shu yerda yozilgan. Reklama yoʻq, sizni boshqa ilova va saytlarda kuzatmaydi va maʼlumotingizni sotmaydi.',
    sections: [
      {
        title: 'Hisobingiz',
        points: [
          'Ismingiz, emailingiz, tilingiz va qoʻshgan boʻlsangiz rasmingiz hamda mobil raqamingiz. Parol faqat hech kim qayta oʻqiy olmaydigan shifrlangan koʻrinishda saqlanadi.',
          'Ishlaydigan tashkilotlaringiz, u yerdagi rolingiz va oxirgi ishlatgan tashkilotingiz.',
        ],
      },
      {
        title: 'Ishingiz',
        points: [
          'Tashkilotda qilgan ishlaringiz shu tashkilotga tegishli: buyurtmalar, yetkazmalar, ombor, toʻlovlar, xabarlar, vazifalar va ular uchun olgan rasmlaringiz, ishlab chiqarish, smenalar, ish haqi va avanslar. Ularni adminlar koʻradi, boshqalar esa roliga qarab koʻradi.',
          'Birga ishlaydigan yetkazib beruvchi va doʻkon umumiy buyurtma, yetkazma, toʻlov, hujjat va xabarlarni koʻradi. Boshqa tashkilotlar koʻrmaydi.',
          'Muhim yozuvlardagi oʻzgarishlar vaqti va kim oʻzgartirgani bilan saqlanadi, shunda xatoni topish mumkin.',
        ],
      },
      {
        title: 'Kamera, joylashuv va xabarlar',
        points: [
          'Kamera shtrix-kodni oʻqiydi va vazifa rasmini oladi. Rasm faqat uni vazifa uchun olganingizda yoki mahsulot, xabar yoki toʻlov uchun olgan yoki tanlaganingizda yuboriladi.',
          'Ish joyingiz smena qayerda boshlanishini tekshirsa, smenani boshlaganda, davom ettirganda yoki tugatganda joylashuvingiz bir marta aniqlanib, ish joyi bilan solishtiriladi. Faqat oʻsha yerda boʻlganingiz saqlanadi, joyning oʻzi saqlanmaydi. Xaritada u “Yaqinimda” bosilganda aniqlanadi. Ilovada kelganda eslatishni yoqsangiz, ilova yopiq boʻlsa ham ish joyini telefonning oʻzi kuzatadi va ilovaga faqat kelganingizni aytadi. Joy yuborilmaydi va saqlanmaydi.',
          'Xabarlarga ruxsat bersangiz, buyurtma, toʻlov, vazifa va suhbatlar haqida bildirish uchun telefoningizning xabar manzili saqlanadi. Hisobdan chiqsangiz, oʻchiriladi.',
        ],
      },
      {
        title: 'Telefoningizda',
        points: [
          'Ilova ochgan roʻyxatlaringizning shifrlangan nusxasini va internetni kutayotgan ishlarni saqlaydi. Hisobdan chiqsangiz yoki ruxsatingiz tugasa, ikkalasi ham oʻchiriladi.',
          'Yuz, barmoq izi yoki telefon kodini telefonning oʻzi tekshiradi va ilovaga faqat “ha” yoki “yoʻq” deydi.',
        ],
      },
      {
        title: 'Yordam beradigan xizmatlar',
        points: [
          'Ilova xabarlari Expo, soʻng Apple yoki Google orqali boradi. Siz yoki tashkilotingiz Telegramʼni ulasa, Telegram orqali ham boradi.',
          'Xarita rasmlari OpenFreeMapʼdan olinadi.',
          'Admin Claude yoki ChatGPT kabi AI yordamchini ulasa, u Sozlamalarda uzilguncha shu admin qila oladigan ishlarni oʻqiy va bajara oladi. U oʻqigan maʼlumotlarni oʻsha yordamchining kompaniyasi qayta ishlaydi.',
        ],
      },
      {
        title: 'Qancha vaqt va tanlovlaringiz',
        points: [
          'Hisobingiz uni oʻchirguningizcha saqlanadi. Uni istalgan vaqtda ilova yoki saytda Sozlamalar → Hisobimni oʻchirish orqali oʻzingiz oʻchirasiz. Ism, email, mobil raqam va rasm darhol oʻchiriladi.',
          'Toʻlov, buyurtma va smena yozuvlari tashkilotning ish hujjati sifatida qoladi. Smena va ish haqi yozuvlarida tashkilot bilgan ismingiz qoladi.',
          'Ilova hisobot davri kabi takroriy tanlovlaringizni eslab, shundan ochiladi. Ularni Sozlamalarda koʻrish, oʻchirib qoʻyish yoki tozalash mumkin.',
          'Sozlamalarda maʼlumotingizni koʻrib oʻzgartirishingiz, tashkilotdan chiqishingiz, telefon sozlamalarida kamera, joylashuv va xabarlarni oʻchirishingiz mumkin.',
        ],
      },
    ],
    updated: 'Oxirgi oʻzgarish: {date}. Muhim narsa oʻzgarsa, avval shu sahifada yoziladi.',
    contact: 'Maʼlumotlaringiz boʻyicha savollar: {contact}',
    haypay: 'HayPay orqali xarid uchun alohida sahifa bor.',
  },
  ru: {
    title: 'Политика конфиденциальности',
    intro:
      'Здесь написано, что HAYDAR SYSTEMS (сайт haydar.store и приложение для магазинов, дистрибьюторов и производителей) хранит о вас, зачем и как долго. Рекламы нет, за вами не следят в других приложениях и на сайтах, и ничего о вас не продают.',
    sections: [
      {
        title: 'Ваш аккаунт',
        points: [
          'Имя, почта, язык, а также фото и номер мобильного, если вы их добавили. Пароль хранится только в зашифрованном виде, прочитать его нельзя.',
          'Организации, в которых вы работаете, ваша роль в них и организация, которую вы открывали последней.',
        ],
      },
      {
        title: 'Ваша работа',
        points: [
          'То, что вы делаете в организации, принадлежит ей: заказы, доставки, склад, оплаты, сообщения, задачи и фото к ним, выпуск, смены, зарплата и авансы. Это видят её администраторы, а остальные — то, что позволяет их роль.',
          'Поставщик и магазин, которые работают вместе, видят общие заказы, доставки, оплаты, документы и сообщения. Другие организации их не видят.',
          'Изменения важных записей хранятся со временем и именем того, кто их сделал, чтобы можно было найти ошибку.',
        ],
      },
      {
        title: 'Камера, место и сообщения',
        points: [
          'Камера читает штрих-коды и снимает фото к задачам. Фото отправляется, только когда вы сами сняли его для задачи либо сняли или выбрали для товара, сообщения или оплаты.',
          'Если на вашей работе проверяют, где начинается смена, место определяется один раз, когда вы начинаете, продолжаете или заканчиваете её, и сравнивается с местом работы. Сохраняется только то, были ли вы там, а не само место. На карте оно определяется, когда вы нажимаете «Рядом со мной». Если вы включили в приложении напоминание о приходе, телефон сам следит за местом работы, даже когда приложение закрыто, и сообщает приложению только, что вы пришли. Само место не отправляется и не сохраняется.',
          'Если вы разрешили уведомления, хранится адрес этого телефона для сообщений о заказах, оплатах, задачах и чатах. При выходе из аккаунта он удаляется.',
        ],
      },
      {
        title: 'На вашем телефоне',
        points: [
          'Приложение хранит зашифрованную копию списков, которые вы открывали, и работу, которая ждёт связи. И то и другое стирается, когда вы выходите из аккаунта или теряете доступ.',
          'Лицо, отпечаток или код телефона проверяет сам телефон и сообщает приложению только «да» или «нет».',
        ],
      },
      {
        title: 'Кто помогает',
        points: [
          'Уведомления приложения идут через Expo, затем через Apple или Google. Если вы или ваша организация подключили Telegram, они идут и через Telegram.',
          'Картинки карты приходят из OpenFreeMap.',
          'Если администратор подключил ИИ-помощника, например Claude или ChatGPT, тот может читать и делать то же, что этот администратор, пока связь не отключат в настройках. Прочитанное им обрабатывает компания этого помощника.',
        ],
      },
      {
        title: 'Как долго и что вы можете сделать',
        points: [
          'Аккаунт хранится, пока вы его не удалите. Это можно сделать самому в любое время: «Настройки» → «Удалить мой аккаунт», в приложении или на сайте. Имя, почта, номер и фото стираются сразу.',
          'Записи об оплатах, заказах и сменах остаются у организации как её рабочие документы. В записях о сменах и зарплате остаётся имя, под которым она вас знала.',
          'Приложение запоминает выбор, который вы повторяете, например период отчёта, и открывается на нём. В настройках это можно посмотреть, выключить или очистить.',
          'В настройках можно посмотреть и изменить свои данные и выйти из организации, а в настройках телефона — отключить камеру, место и уведомления.',
        ],
      },
    ],
    updated:
      'Последнее изменение: {date}. Если изменится что-то важное, сначала это появится здесь.',
    contact: 'Вопросы о ваших данных: {contact}',
    haypay: 'О покупках через HayPay рассказано на отдельной странице.',
  },
};
