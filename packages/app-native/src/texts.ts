/**
 * Every text this package shows, so both apps have it in four languages. An app's own dictionary
 * wins when it has the same text.
 */
export const NATIVE_TEXTS: Record<string, { ko: string; uz: string; ru: string }> = {
  'Choose the screenshot': {
    ko: '스크린샷 선택',
    uz: 'Skrinshotni tanlash',
    ru: 'Выбрать скриншот',
  },
  'PDF receipt': { ko: 'PDF 영수증', uz: 'PDF chek', ru: 'PDF-чек' },
  'Add a screenshot of the transfer': {
    ko: '이체 화면 캡처를 추가하세요',
    uz: 'O‘tkazma skrinshotini qo‘shing',
    ru: 'Добавьте скриншот перевода',
  },
  Paste: { ko: '붙여넣기', uz: 'Joylashtirish', ru: 'Вставить' },
  'Proof added': { ko: '증빙 추가됨', uz: 'Tasdiq qo‘shildi', ru: 'Подтверждение добавлено' },
  'Transfer screenshot': {
    ko: '이체 화면 캡처',
    uz: 'O‘tkazma skrinshoti',
    ru: 'Скриншот перевода',
  },
  'Use a file of at most 10 MB.': {
    ko: '10MB 이하의 파일을 사용하세요.',
    uz: 'Hajmi 10 MB dan oshmaydigan fayl tanlang.',
    ru: 'Используйте файл не больше 10 МБ.',
  },
  'Use a screenshot (picture) or a PDF receipt.': {
    ko: '화면 캡처(사진)나 PDF 영수증을 사용하세요.',
    uz: 'Skrinshot (rasm) yoki PDF kvitansiyadan foydalaning.',
    ru: 'Используйте скриншот (изображение) или PDF-квитанцию.',
  },
  'No picture to paste. Take a screenshot in your bank app and copy it first.': {
    ko: '붙여넣을 사진이 없습니다. 은행 앱에서 화면을 캡처해 먼저 복사하세요.',
    uz: 'Joylashtirish uchun rasm yo‘q. Avval bank ilovasida skrinshot olib, nusxa ko‘chiring.',
    ru: 'Нечего вставить. Сделайте скриншот в банковском приложении и сначала скопируйте его.',
  },
  Change: { ko: '변경', uz: 'O‘zgartirish', ru: 'Изменить' },
  Language: { ko: '언어', uz: 'Til', ru: 'Язык' },
  Copied: { ko: '복사됨', uz: 'Nusxalandi', ru: 'Скопировано' },
  Copy: { ko: '복사', uz: 'Nusxalash', ru: 'Копировать' },
  'Allow the camera': { ko: '카메라 허용', uz: 'Kameraga ruxsat berish', ru: 'Разрешить камеру' },
  'Uploading…': { ko: '업로드 중…', uz: 'Yuklanmoqda…', ru: 'Загрузка…' },
  'Add a photo': { ko: '사진 추가', uz: 'Rasm qo‘shish', ru: 'Добавить фото' },
  'Remove photo': { ko: '사진 삭제', uz: 'Rasmni olib tashlash', ru: 'Удалить фото' },
  Photo: { ko: '사진', uz: 'Rasm', ru: 'Фото' },
  'Earlier messages': { ko: '이전 메시지', uz: 'Oldingi xabarlar', ru: 'Более ранние сообщения' },
  Seen: { ko: '읽음', uz: 'Ko‘rildi', ru: 'Прочитано' },
  Message: { ko: '메시지', uz: 'Xabar', ru: 'Сообщение' },
  'Write a message': { ko: '메시지 입력', uz: 'Xabar yozing', ru: 'Напишите сообщение' },
  Send: { ko: '보내기', uz: 'Yuborish', ru: 'Отправить' },
  Barcode: { ko: '바코드', uz: 'Shtrix-kod', ru: 'Штрихкод' },
  Cancel: { ko: '취소', uz: 'Bekor qilish', ru: 'Отмена' },
  Close: { ko: '닫기', uz: 'Yopish', ru: 'Закрыть' },
  Find: { ko: '찾기', uz: 'Topish', ru: 'Найти' },
  'Hold still, reading again…': {
    ko: '그대로 잡고 계세요, 다시 읽는 중…',
    uz: "Qimirlatmay turing, qayta o'qilmoqda…",
    ru: 'Держите неподвижно, читаю ещё раз…',
  },
  Light: { ko: '조명', uz: 'Chiroq', ru: 'Подсветка' },
  'Light off': { ko: '조명 끄기', uz: 'Chiroqni o‘chirish', ru: 'Выключить подсветку' },
  'Loading…': { ko: '불러오는 중…', uz: 'Yuklanmoqda…', ru: 'Загрузка…' },
  'No connection to the server. Check the internet and try again.': {
    ko: '서버에 연결할 수 없습니다. 인터넷을 확인하고 다시 시도하세요.',
    uz: 'Server bilan aloqa yoʻq. Internetni tekshirib, qayta urinib koʻring.',
    ru: 'Нет связи с сервером. Проверьте интернет и попробуйте снова.',
  },
  'No connection. This is what it showed on {when}.': {
    ko: '연결이 없습니다. {when}에 표시된 내용입니다.',
    uz: 'Internet yoʻq. {when} dagi holati koʻrsatilgan.',
    ru: 'Нет связи. Показано, как было {when}.',
  },
  'Nothing here yet.': {
    ko: '아직 아무것도 없습니다.',
    uz: 'Hozircha hech narsa yo‘q.',
    ru: 'Здесь пока ничего нет.',
  },
  'Open phone settings': {
    ko: '휴대폰 설정 열기',
    uz: 'Telefon sozlamalarini ochish',
    ru: 'Открыть настройки телефона',
  },
  'Open {app}': { ko: '{app} 열기', uz: '{app}ni ochish', ru: 'Открыть {app}' },
  'Point at a barcode': {
    ko: '바코드를 비추세요',
    uz: 'Shtrix-kodga qarating',
    ru: 'Наведите на штрихкод',
  },
  'Scan the store’s QR poster': {
    ko: '매장 QR 포스터 스캔하기',
    uz: 'Do‘kon QR plakatini skanerlash',
    ru: 'Отсканируйте QR-плакат магазина',
  },
  'Scan with the camera': {
    ko: '카메라로 스캔',
    uz: 'Kamera bilan skanerlash',
    ru: 'Сканировать камерой',
  },
  'Something went wrong. Try again.': {
    ko: '문제가 발생했습니다. 다시 시도하세요.',
    uz: 'Xatolik yuz berdi. Qayta urinib koʻring.',
    ru: 'Что-то пошло не так. Попробуйте снова.',
  },
  'The camera is blocked for this app.': {
    ko: '이 앱의 카메라가 차단되었습니다.',
    uz: 'Bu ilova uchun kamera bloklangan.',
    ru: 'Камера заблокирована для этого приложения.',
  },
  'Try again': { ko: '다시 시도', uz: 'Qayta urinish', ru: 'Повторить' },
  'Turn the beep off': { ko: '삐 소리 끄기', uz: 'Signalni o‘chirish', ru: 'Выключить звук' },
  'Turn the beep on': { ko: '삐 소리 켜기', uz: 'Signalni yoqish', ru: 'Включить звук' },
  'Type a barcode instead': {
    ko: '바코드 직접 입력',
    uz: "Shtrix-kodni qo'lda kiritish",
    ru: 'Ввести штрихкод вручную',
  },
  'Your session ended. Sign in again.': {
    ko: '세션이 끝났습니다. 다시 로그인하세요.',
    uz: 'Seans tugadi. Qayta kiring.',
    ru: 'Сеанс завершён. Войдите снова.',
  },
  '{app} is locked': {
    ko: '{app}가 잠겨 있습니다',
    uz: '{app} qulflangan',
    ru: 'Приложение {app} заблокировано',
  },
  '{app} reads the barcode of what you pick up. It takes no pictures while scanning.': {
    ko: '{app}가 집어 든 상품의 바코드를 읽습니다. 스캔 중에는 사진을 찍지 않습니다.',
    uz: '{app} olgan mahsulotingiz shtrix-kodini o‘qiydi. Skanerlashda rasm olinmaydi.',
    ru: '{app} читает штрихкод товара, который вы взяли. Во время сканирования снимки не делаются.',
  },
  'Delete my account': { ko: '내 계정 삭제', uz: 'Hisobimni o‘chirish', ru: 'Удалить мой аккаунт' },
  'You are the only owner of {names}. Hand ownership to someone first, or delete the organization.':
    {
      ko: '{names}의 유일한 소유자입니다. 먼저 다른 사람에게 소유권을 넘기거나 조직을 삭제하세요.',
      uz: 'Siz {names}ning yagona egasisiz. Avval egalikni boshqaga bering yoki tashkilotni o‘chiring.',
      ru: 'Вы единственный владелец {names}. Сначала передайте владение или удалите организацию.',
    },
  'A payment, coupon order or refund is not finished yet. Cancel it or wait for the store.': {
    ko: '아직 끝나지 않은 결제, 쿠폰 주문 또는 환불이 있습니다. 취소하거나 매장 처리를 기다리세요.',
    uz: 'To‘lov, kupon buyurtmasi yoki qaytarish hali tugamagan. Bekor qiling yoki do‘konni kuting.',
    ru: 'Есть незавершённая оплата, заказ купона или возврат. Отмените или дождитесь магазина.',
  },
  'Your name, email, phone number and picture are erased now, and you are signed out everywhere. This cannot be undone.':
    {
      ko: '이름, 이메일, 전화번호, 사진이 바로 지워지고 모든 기기에서 로그아웃됩니다. 되돌릴 수 없습니다.',
      uz: 'Ism, email, telefon raqami va rasmingiz hozir o‘chiriladi, hamma qurilmadan chiqasiz. Buni ortga qaytarib bo‘lmaydi.',
      ru: 'Имя, почта, номер телефона и фото стираются сразу, и вы выходите со всех устройств. Отменить это нельзя.',
    },
  'Payment, purchase, order and shift records stay with the store or organization.': {
    ko: '결제, 구매, 주문, 근무 기록은 매장이나 조직에 남습니다.',
    uz: 'To‘lov, xarid, buyurtma va smena yozuvlari do‘kon yoki tashkilotda qoladi.',
    ru: 'Записи об оплатах, покупках, заказах и сменах остаются у магазина или организации.',
  },
  'You leave {names}.': {
    ko: '{names}에서 나가게 됩니다.',
    uz: 'Siz {names}dan chiqasiz.',
    ru: 'Вы покидаете {names}.',
  },
  '{amount} won in coupons': {
    ko: '쿠폰 {amount}원',
    uz: '{amount} von kupon',
    ru: '{amount} вон купонами',
  },
  '{amount} points': { ko: '{amount}포인트', uz: '{amount} ball', ru: '{amount} баллов' },
  'I give up this money and these points.': {
    ko: '이 금액과 포인트를 포기합니다.',
    uz: 'Bu pul va ballardan voz kechaman.',
    ru: 'Я отказываюсь от этих денег и баллов.',
  },
  'Your password': { ko: '내 비밀번호', uz: 'Parolingiz', ru: 'Ваш пароль' },
  'Keep my account': { ko: '계정 유지', uz: 'Hisobimni qoldirish', ru: 'Оставить аккаунт' },
  'Delete for good': { ko: '영구 삭제', uz: 'Butunlay o‘chirish', ru: 'Удалить навсегда' },
  'Messages on this phone': {
    ko: '이 휴대폰으로 알림 받기',
    uz: 'Shu telefonga xabarlar',
    ru: 'Уведомления на этом телефоне',
  },
  On: { ko: '켜짐', uz: 'Yoqilgan', ru: 'Включено' },
  'Turn on': { ko: '켜기', uz: 'Yoqish', ru: 'Включить' },
  'Lock {app}': { ko: '{app} 잠금', uz: '{app} ilovasini qulflash', ru: 'Закрывать {app}' },
  'Opens with your face, finger or phone code after 5 minutes away.': {
    ko: '5분 넘게 떠나 있으면 얼굴, 지문 또는 휴대폰 암호로 엽니다.',
    uz: '5 daqiqadan keyin yuz, barmoq izi yoki telefon kodi bilan ochiladi.',
    ru: 'После 5 минут отсутствия открывается по лицу, отпечатку или коду телефона.',
  },
};
