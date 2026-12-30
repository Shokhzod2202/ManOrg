/**
 * Texts only the phone app has. Everything else comes from the two websites' dictionaries, so one
 * wording is changed in one place.
 */
export const OWN_TEXTS: Record<string, { ko: string; uz: string; ru: string }> = {
  '“You came to work. Start shift”, before a planned shift.': {
    ko: '예정된 근무 전에 “출근하셨습니다. 근무를 시작하세요” 알림을 받습니다.',
    uz: 'Rejadagi smenadan oldin: “Ishga keldingiz. Smenani boshlang”.',
    ru: 'Перед плановой сменой: «Вы пришли на работу. Начните смену».',
  },
  '{n} order': { ko: '주문 {n}건', uz: '{n} ta buyurtma', ru: '{n} заказ' },
  '{n} pack': { ko: '{n}포장', uz: '{n} qadoq', ru: '{n} упаковка' },
  '{n}: {q} × {name}. No signal: it waits on this phone and is sent by itself.': {
    ko: '{n}: {q} × {name}. 신호가 없어 이 휴대폰에 보관했다가 자동으로 전송합니다.',
    uz: '{n}: {q} × {name}. Aloqa yoʻq: shu telefonda turadi va oʻzi yuboriladi.',
    ru: '{n}: {q} × {name}. Нет связи: сохранено на телефоне и отправится само.',
  },
  '0 to 14 days.': { ko: '0~14일로 입력하세요.', uz: '0 dan 14 kungacha.', ru: 'От 0 до 14 дней.' },
  'All settings': { ko: '모든 설정', uz: 'Barcha sozlamalar', ru: 'Все настройки' },
  'Allow the camera': { ko: '카메라 허용', uz: 'Kameraga ruxsat berish', ru: 'Разрешить камеру' },
  'Allow the camera to finish tasks with a photo.': {
    ko: '사진으로 작업을 완료하려면 카메라를 허용하세요.',
    uz: 'Vazifani surat bilan yakunlash uchun kameraga ruxsat bering.',
    ru: 'Разрешите камеру, чтобы завершать задачи с фото.',
  },
  'Asked: 1 pack, not bought yet': {
    ko: '1팩 요청됨, 아직 구매 전',
    uz: '1 qadoq soʻralgan, hali olinmagan',
    ru: 'Запрошена 1 упаковка, ещё не куплена',
  },
  'Cancel the order': { ko: '주문 취소', uz: 'Buyurtmani bekor qilish', ru: 'Отменить заказ' },
  'Cancel this order?': {
    ko: '이 주문을 취소할까요?',
    uz: 'Bu buyurtma bekor qilinsinmi?',
    ru: 'Отменить этот заказ?',
  },
  'Changes are recorded with the old and new time.': {
    ko: '변경하면 이전 시간과 새 시간이 함께 기록됩니다.',
    uz: 'Oʻzgarishlar eski va yangi vaqti bilan yozib boriladi.',
    ru: 'Изменения записываются со старым и новым временем.',
  },
  'Changes of this item wait to be sent; they are not in the number above yet.': {
    ko: '이 상품의 변경 사항이 전송 대기 중이며, 위 수량에는 아직 반영되지 않았습니다.',
    uz: 'Bu mahsulot boʻyicha oʻzgarishlar yuborilishini kutmoqda, yuqoridagi songa hali qoʻshilmagan.',
    ru: 'Изменения по этому товару ждут отправки и пока не учтены в числе выше.',
  },
  'Clear search': { ko: '검색어 지우기', uz: 'Qidiruvni tozalash', ru: 'Очистить поиск' },
  'Correcting a day needs a connection.': {
    ko: '하루 기록을 고치려면 인터넷 연결이 필요합니다.',
    uz: 'Kunni tuzatish uchun internet kerak.',
    ru: 'Чтобы исправить день, нужен интернет.',
  },
  'Create or join an organization': {
    ko: '조직 만들기 또는 참여하기',
    uz: 'Tashkilot yaratish yoki unga qoʻshilish',
    ru: 'Создать организацию или вступить',
  },
  'Days with output': { ko: '생산한 날', uz: 'Natijali kunlar', ru: 'Дни с выработкой' },
  'Enter your email and we will send you a link.': {
    ko: '이메일을 입력하면 링크를 보내 드립니다.',
    uz: 'Emailingizni kiriting, sizga havola yuboramiz.',
    ru: 'Введите email, и мы пришлём ссылку.',
  },
  'Expiry alerts and how many days count as near': {
    ko: '유통기한 알림과 임박 기준 일수',
    uz: 'Muddat ogohlantirishlari va necha kun yaqin sanalishi',
    ru: 'Уведомления о сроках и за сколько дней срок считается близким',
  },
  'Finish task': { ko: '작업 완료', uz: 'Vazifani yakunlash', ru: 'Завершить задачу' },
  'For stores, distributors and producers, and the people who work there.': {
    ko: '매장, 유통업체, 생산업체와 그곳에서 일하는 분들을 위한 앱입니다.',
    uz: 'Doʻkonlar, distribyutorlar, ishlab chiqaruvchilar va ularda ishlaydiganlar uchun.',
    ru: 'Для магазинов, дистрибьюторов, производителей и их сотрудников.',
  },
  'Forgot password?': {
    ko: '비밀번호를 잊으셨나요?',
    uz: 'Parolni unutdingizmi?',
    ru: 'Забыли пароль?',
  },
  'Get work messages on this phone?': {
    ko: '이 휴대폰으로 업무 알림을 받을까요?',
    uz: 'Ish xabarlarini shu telefonga olasizmi?',
    ru: 'Получать рабочие сообщения на этот телефон?',
  },
  'HAYDAR SYSTEMS uses location in the background to notice that you came to {name}, even when the app is closed.':
    {
      ko: 'HAYDAR SYSTEMS는 앱이 닫혀 있어도 {name}에 도착한 것을 알 수 있도록 백그라운드에서 위치를 사용합니다.',
      uz: 'HAYDAR SYSTEMS ilova yopiq boʻlsa ham {name} joyiga kelganingizni bilish uchun joylashuvdan fonda foydalanadi.',
      ru: 'HAYDAR SYSTEMS использует место в фоне, чтобы заметить, что вы пришли в {name}, даже когда приложение закрыто.',
    },
  'If an account uses this email, a link to choose a new password is on its way. It works for 30 minutes.':
    {
      ko: '이 이메일을 쓰는 계정이 있으면 새 비밀번호를 정하는 링크를 보냈습니다. 링크는 30분 동안 유효합니다.',
      uz: 'Agar bu email bilan hisob boʻlsa, yangi parol tanlash havolasi yuborildi. U 30 daqiqa ishlaydi.',
      ru: 'Если этот email привязан к аккаунту, ссылка для нового пароля уже в пути. Она действует 30 минут.',
    },
  'It was not sent.': {
    ko: '아직 전송되지 않았습니다.',
    uz: 'Hali yuborilmagan.',
    ru: 'Это ещё не отправлено.',
  },
  Join: { ko: '참여', uz: 'Qoʻshilish', ru: 'Вступить' },
  'Keep the order': { ko: '주문 유지', uz: 'Buyurtmani qoldirish', ru: 'Оставить заказ' },
  'Location is not allowed all the time. Allow it in the phone settings.': {
    ko: '위치가 항상 허용되어 있지 않습니다. 휴대폰 설정에서 허용하세요.',
    uz: 'Joylashuvga doimiy ruxsat yoʻq. Telefon sozlamalarida ruxsat bering.',
    ru: 'Место не разрешено постоянно. Разрешите его в настройках телефона.',
  },
  'Look at it first': { ko: '먼저 확인하기', uz: 'Avval koʻrib chiqish', ru: 'Сначала посмотреть' },
  'Made alone as well?': {
    ko: '혼자서도 만들었나요?',
    uz: 'Yolgʻiz ham tayyorladingizmi?',
    ru: 'Сделано и в одиночку?',
  },
  'New orders, tasks and approvals that wait for you. Choose which ones in All settings.': {
    ko: '새 주문, 작업, 승인할 일을 알려 드립니다. 받을 알림은 모든 설정에서 고르세요.',
    uz: 'Yangi buyurtmalar, vazifalar va tasdiq kutayotgan ishlar. Qaysilari kelishini Barcha sozlamalarda tanlang.',
    ru: 'Новые заказы, задачи и то, что ждёт вашего подтверждения. Выберите нужное в разделе «Все настройки».',
  },
  'Next you create your organization, or ask to join the one you work for.': {
    ko: '다음 화면에서 조직을 만들거나, 일하는 곳에 참여를 요청합니다.',
    uz: 'Keyin tashkilotingizni yaratasiz yoki ishlayotgan joyingizga qoʻshilishni soʻraysiz.',
    ru: 'Дальше вы создадите организацию или попроситесь в ту, где работаете.',
  },
  'No signal: your count waits on this phone and is sent by itself.': {
    ko: '신호가 없어 재고 기록을 이 휴대폰에 보관했다가 자동으로 전송합니다.',
    uz: 'Aloqa yoʻq: sanoq shu telefonda turadi va oʻzi yuboriladi.',
    ru: 'Нет связи: пересчёт сохранён на телефоне и отправится сам.',
  },
  'Not on the truck yet. Open it to go on or to save it on the truck.': {
    ko: '아직 트럭에 없습니다. 열어서 이어서 하거나 트럭에 저장하세요.',
    uz: 'Hali yuk mashinasida emas. Davom etish yoki yuk mashinasiga saqlash uchun oching.',
    ru: 'Пока не на машине. Откройте, чтобы продолжить или сохранить на машине.',
  },
  'Not saved: {title}': {
    ko: '저장되지 않음: {title}',
    uz: 'Saqlanmadi: {title}',
    ru: 'Не сохранено: {title}',
  },
  'Nothing was finished on this day.': {
    ko: '이 날 끝낸 할 일이 없습니다.',
    uz: 'Bu kuni hech narsa tugatilmagan.',
    ru: 'В этот день ничего не завершено.',
  },
  'On this phone': { ko: '이 휴대폰에만 있음', uz: 'Shu telefonda', ru: 'Только на этом телефоне' },
  'Pick {what} on a clock': {
    ko: '시계에서 {what} 선택',
    uz: '{what}: soatdan tanlash',
    ru: '{what}: выбрать на часах',
  },
  Plan: { ko: '계획', uz: 'Reja', ru: 'План' },
  'Privacy policy': {
    ko: '개인정보 처리방침',
    uz: 'Maxfiylik siyosati',
    ru: 'Политика конфиденциальности',
  },
  Reply: { ko: '답장', uz: 'Javob yozish', ru: 'Ответить' },
  'Save this order?': {
    ko: '이 주문을 저장할까요?',
    uz: 'Bu buyurtma saqlansinmi?',
    ru: 'Сохранить этот заказ?',
  },
  'Saving needs a connection. What you type stays on this phone.': {
    ko: '저장하려면 인터넷 연결이 필요합니다. 입력한 내용은 이 휴대폰에 남아 있습니다.',
    uz: 'Saqlash uchun internet kerak. Yozganlaringiz shu telefonda qoladi.',
    ru: 'Для сохранения нужен интернет. Введённое останется на этом телефоне.',
  },
  'Send the link': { ko: '링크 보내기', uz: 'Havolani yuborish', ru: 'Отправить ссылку' },
  'Shift buttons need a connection.': {
    ko: '근무 버튼은 인터넷 연결이 필요합니다.',
    uz: 'Smena tugmalari uchun internet kerak.',
    ru: 'Для кнопок смены нужен интернет.',
  },
  'tab: Next order': { ko: '다음 주문', uz: 'Keyingisi', ru: 'Текущий' },
  'tab: No time set': { ko: '시간 미정', uz: 'Vaqtsiz', ru: 'Без времени' },
  'Take again': { ko: '다시 찍기', uz: 'Qayta olish', ru: 'Переснять' },
  'Take away': { ko: '빼기', uz: 'Ayirish', ru: 'Списать' },
  'Take photo': { ko: '사진 찍기', uz: 'Suratga olish', ru: 'Сделать фото' },
  'Tap the days they work.': {
    ko: '근무하는 요일을 누르세요.',
    uz: 'Ishlaydigan kunlarini bosing.',
    ru: 'Нажмите дни, когда человек работает.',
  },
  'The email or password is incorrect.': {
    ko: '이메일 또는 비밀번호가 올바르지 않습니다.',
    uz: 'Email yoki parol notoʻgʻri.',
    ru: 'Неверный email или пароль.',
  },
  'The page could not be opened. Check your connection.': {
    ko: '페이지를 열 수 없습니다. 인터넷 연결을 확인하세요.',
    uz: 'Sahifa ochilmadi. Internetni tekshiring.',
    ru: 'Не удалось открыть страницу. Проверьте интернет.',
  },
  'These are sent by themselves, once each, when the signal is back.': {
    ko: '신호가 돌아오면 하나씩 한 번만 자동으로 전송됩니다.',
    uz: 'Aloqa tiklangach, har biri bir marta oʻzi yuboriladi.',
    ru: 'Когда связь появится, всё отправится само, каждое один раз.',
  },
  'These numbers were typed before and are not saved yet.': {
    ko: '전에 입력한 숫자이며 아직 저장되지 않았습니다.',
    uz: 'Bu sonlar oldin kiritilgan, hali saqlanmagan.',
    ru: 'Эти числа введены раньше и ещё не сохранены.',
  },
  'This phone': { ko: '이 휴대폰', uz: 'Shu telefon', ru: 'Этот телефон' },
  'Type more letters to see the rest.': {
    ko: '글자를 더 입력하면 나머지도 볼 수 있습니다.',
    uz: 'Qolganini koʻrish uchun yana harf yozing.',
    ru: 'Введите ещё буквы, чтобы увидеть остальное.',
  },
  'Type the time like 18:05.': {
    ko: '시간을 18:05처럼 입력하세요.',
    uz: 'Vaqtni 18:05 kabi yozing.',
    ru: 'Введите время в виде 18:05.',
  },
  'Waiting to send': { ko: '전송 대기 중', uz: 'Yuborishni kutmoqda', ru: 'Ждёт отправки' },
  Work: { ko: '업무', uz: 'Ish', ru: 'Работа' },
  'Yes, tell me': { ko: '네, 알려 주세요', uz: 'Ha, xabar bering', ru: 'Да, сообщить' },
  'Your location is never sent or kept, and your shift never starts by itself. The phone asks you next: choose “Always” or “Allow all the time”.':
    {
      ko: '위치는 전송하거나 저장하지 않으며, 근무가 저절로 시작되지 않습니다. 다음에 휴대폰이 물으면 “항상” 또는 “항상 허용”을 선택하세요.',
      uz: 'Joylashuvingiz yuborilmaydi va saqlanmaydi, smena oʻzi boshlanmaydi. Keyin telefon soʻraydi: “Doimo” yoki “Har doim ruxsat berish”ni tanlang.',
      ru: 'Место не отправляется и не сохраняется, смена не начинается сама. Дальше спросит телефон: выберите «Всегда» или «Разрешить в любом режиме».',
    },
  'Your photo waits on this phone and is sent when the signal is back.': {
    ko: '사진이 휴대폰에 보관되어 있으며 신호가 돌아오면 전송됩니다.',
    uz: 'Suratingiz telefonda turibdi, aloqa tiklangach yuboriladi.',
    ru: 'Фото хранится на телефоне и отправится, когда появится связь.',
  },
};
