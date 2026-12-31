/**
 * Phase 3 languages for text the server sends (phone push, Telegram, the arrival reminder). The
 * English template is the key; a missing translation falls back to English. `{name}` parts are
 * filled after translating, so names and numbers are never translated.
 */
export type Locale = 'en' | 'ko' | 'uz' | 'ru';

const KO: Record<string, string> = {
  '{store} gave you a membership until {day}. You see member prices now.':
    '{store}에서 {day}까지 멤버십을 드렸습니다. 이제 회원가가 보입니다.',
  'Your membership at {store} ends on {day}. It does not renew by itself.':
    '{store} 멤버십이 {day}에 끝납니다. 자동으로 연장되지 않습니다.',
  '{store} ended your membership: {reason}. <b>{amount} won</b> went back to your coupon balance.':
    '{store}에서 멤버십을 종료했습니다: {reason}. <b>{amount}원</b>이 쿠폰 잔액으로 돌아왔습니다.',
  '{store} ended your membership: {reason}.': '{store}에서 멤버십을 종료했습니다: {reason}.',
  // Store platform M5: the system admin's words go in the holes untranslated.
  '<b>{title}</b>\n{body}': '<b>{title}</b>\n{body}',
  // Store platform M3: stock expiry alerts.
  '{item}: {quantity} expire on {date} ({days} days left)':
    '{item}: {quantity}개가 {date}에 만료됩니다 ({days}일 남음)',
  '{item}: {quantity} expired on {date}': '{item}: {quantity}개가 {date}에 만료되었습니다',
  'Running out: {items}. {n} to order in all.':
    '떨어져 가는 상품: {items}. 주문할 상품은 모두 {n}개입니다.',
  'Near expiry: {near} within {days} days, {expired} already expired.':
    '유통기한 임박: {days}일 이내 {near}개, 이미 만료 {expired}개.',
  'Delivery from {supplier} ({date}) needs items chosen to go into stock: {items}':
    '{supplier}의 배송({date})을 재고에 넣으려면 품목을 선택하세요: {items}',
  'New task: <b>{title}</b>\nDue {due}': '새 업무: <b>{title}</b>\n마감 {due}',
  'New task: <b>{title}</b>': '새 업무: <b>{title}</b>',
  'Task done with a photo: <b>{title}</b>': '사진과 함께 완료된 업무: <b>{title}</b>',
  'Done on their own, with a photo: <b>{title}</b>': '자발적으로 한 일, 사진 포함: <b>{title}</b>',
  '{name} logged that they made nothing on {date}.':
    '{name}님이 {date}에 만든 것이 없다고 기록했습니다.',
  'A store applied to order from you.': '매장이 주문을 신청했습니다.',
  'Someone applied to join as an employee.': '누군가 직원으로 가입을 신청했습니다.',
  'Not done by {date}: <b>{title}</b> ({who})': '{date}까지 하지 않음: <b>{title}</b> ({who})',
  'for {date}': '{date} 배송',
  'by {name}': '{name} 님',
  '<b>{name}</b> applied to join as an employee.':
    '<b>{name}</b>님이 직원으로 가입을 신청했습니다.',
  '<b>{name}</b> applied to order from you as a store.':
    '<b>{name}</b>이(가) 매장으로 주문을 신청했습니다.',
  'Your application was approved. You can sign in and start.':
    '신청이 승인되었습니다. 로그인해서 시작하세요.',
  'Your application was not approved.': '신청이 승인되지 않았습니다.',
  '<b>{name}</b> was deleted by its owner. It can be restored within 30 days.':
    '<b>{name}</b>이(가) 소유자에 의해 삭제되었습니다. 30일 안에 복구할 수 있습니다.',
  'Ingredient order: <b>{name}</b> × {quantity} packs': '재료 주문: <b>{name}</b> × {quantity}포장',
  'An ingredient order was bought. Check it when it arrives.':
    '재료 주문을 구매했습니다. 도착하면 확인하세요.',
  'Arrived and ready to use: <b>{name}</b> × {quantity} packs':
    '도착해서 사용할 수 있습니다: <b>{name}</b> × {quantity}팩',
  'Order today: <b>{name}</b>': '오늘 주문: <b>{name}</b>',
  'Ingredient order changed: <b>{name}</b> {from} → {quantity} packs':
    '재료 주문 변경: <b>{name}</b> {from} → {quantity}포장',
  'Reminder: <b>{name}</b> × {quantity} packs is still not bought':
    '다시 알림: <b>{name}</b> × {quantity}포장을 아직 구매하지 않았습니다',
  '{emoji} on your task <b>{title}</b>': '내 작업 <b>{title}</b>에 {emoji}',
  'Comment on <b>{title}</b>: {text}': '<b>{title}</b>에 댓글: {text}',
  'A store placed an order.': '매장이 주문했습니다.',
  '<b>{name}</b> asks you to confirm what was owed on {date}: <b>{amount} won</b>.':
    '<b>{name}</b>이(가) {date} 기준 미지급금 확인을 요청합니다: <b>{amount}원</b>.',
  '<b>{name}</b> confirmed what was owed on {date}: <b>{amount} won</b>.':
    '<b>{name}</b>이(가) {date} 기준 미지급금을 확인했습니다: <b>{amount}원</b>.',
  '<b>{name}</b> asks you to look after its list of your products. Open it to accept.':
    '<b>{name}</b>이(가) 귀사 상품 목록의 관리를 요청합니다. 열어서 수락하세요.',
  '<b>{name}</b> now looks after its list in your Suppliers.':
    '이제 <b>{name}</b>이(가) 공급업체의 자기 목록을 관리합니다.',
  '<b>{name}</b> did not take over its list. You manage it as before.':
    '<b>{name}</b>이(가) 목록 관리를 맡지 않았습니다. 지금처럼 직접 관리합니다.',
  '<b>{name}</b> took back its list. You no longer see it.':
    '<b>{name}</b>이(가) 목록을 회수했습니다. 더 이상 보이지 않습니다.',
  '<b>{name}</b> no longer looks after its list. You manage it again; nothing was removed.':
    '<b>{name}</b>이(가) 목록 관리를 그만두었습니다. 다시 직접 관리하며, 지워진 것은 없습니다.',
  '<b>{name}</b> changed a price: {item}, {from} → <b>{to}</b> won.':
    '<b>{name}</b>이(가) 가격을 바꿨습니다: {item}, {from} → <b>{to}</b>원.',
  '<b>{store}</b> placed order #{number}, pickup {date}.':
    '<b>{store}</b>이(가) 주문 #{number}을(를) 넣었습니다. 픽업 {date}.',
  '<b>{store}</b> changed order #{number}, pickup {date}.':
    '<b>{store}</b>이(가) 주문 #{number}을(를) 바꿨습니다. 픽업 {date}.',
  '<b>{store}</b> cancelled order #{number}.':
    '<b>{store}</b>이(가) 주문 #{number}을(를) 취소했습니다.',
  'A store disconnected from you: <b>{name}</b>. Old orders and payments stay.':
    '매장이 연결을 해제했습니다: <b>{name}</b>. 이전 주문과 결제는 그대로 남습니다.',
  'Your order was changed by the bakery.': '빵집이 주문을 변경했습니다.',
  'Your supplier confirmed your order.': '공급업체가 주문을 확인했습니다.',
  'A stock count is waiting for your approval.': '재고 실사가 승인을 기다리고 있습니다.',
  'Your stock count was approved.': '재고 실사가 승인되었습니다.',
  'Your stock count was rejected. Please count again.':
    '재고 실사가 반려되었습니다. 다시 세어 주세요.',
  '<b>{name}</b>, {date}: {message}': '<b>{name}</b>, {date}: {message}',
  'Your shift correction for <b>{date}</b> was approved.':
    '<b>{date}</b> 근무 수정 요청이 승인되었습니다.',
  'Your shift correction for <b>{date}</b> was not approved.':
    '<b>{date}</b> 근무 수정 요청이 승인되지 않았습니다.',
  'A store asked to change an order.': '매장이 주문 변경을 요청했습니다.',
  'Your order change was accepted.': '주문 변경이 수락되었습니다.',
  'Change accepted: <b>{product}</b> now {quantity}':
    '변경 수락: <b>{product}</b> 이제 {quantity}개',
  'Change not accepted: <b>{product}</b>': '변경 거절: <b>{product}</b>',
  '<b>{seller}</b> asks for payment: the delivery of {date} came to <b>{amount} won</b>. You owe <b>{due} won</b> in total.':
    '<b>{seller}</b>의 결제 요청: {date} 배송 금액은 <b>{amount}원</b>입니다. 총 <b>{due}원</b>을 결제해야 합니다.',
  'Reminder from <b>{seller}</b>: you owe <b>{due} won</b>. Pay and confirm it in Payments.':
    '<b>{seller}</b> 결제 알림: <b>{due}원</b>이 남아 있습니다. 결제 후 결제 메뉴에서 확인해 주세요.',
  'Time to order from <b>{seller}</b> for {date}. Orders close on {day} at {time}; your usual order is ready to check.':
    '<b>{seller}</b>에 {date} 주문할 시간이에요. 주문 마감은 {day} {time}이고, 평소 주문을 확인할 수 있어요.',
  'Time to order from <b>{seller}</b> for {date}. Orders close at {time}; your usual order is ready to check.':
    '<b>{seller}</b>에 {date} 주문할 시간이에요. 주문 마감은 {time}이고, 평소 주문을 확인할 수 있어요.',
  'Your delivery from <b>{seller}</b> is today, expected at {time}.':
    '오늘 <b>{seller}</b> 배송이 있어요. {time}에 도착할 예정이에요.',
  'Reminder: order from <b>{supplier}</b> today. Your usual order is ready to check.':
    '오늘 <b>{supplier}</b>에 주문할 날이에요. 평소 주문이 준비돼 있으니 확인해 주세요.',
  'Reminder: you owe <b>{supplier}</b> <b>{due} won</b>.':
    '<b>{supplier}</b>에 갚을 금액이 <b>{due}원</b> 있어요.',
  'No tax invoice from <b>{supplier}</b> for {month} yet. Ask for it.':
    '<b>{supplier}</b>의 {month} 세금계산서가 아직 없어요. 요청해 주세요.',
  'Your delivery from <b>{seller}</b> is today.': '오늘 <b>{seller}</b> 배송이 있어요.',
  'Your standing order from <b>{seller}</b> for {date} is ready. Check it and place it before {time}.':
    '<b>{seller}</b> {date} 정기 주문이 준비됐어요. {time} 전에 확인하고 주문하세요.',
  'You are the driver for <b>{store}</b>, delivery {date}.':
    '<b>{store}</b> {date} 배송의 운전 담당입니다.',
  'You are the loader for <b>{store}</b>, delivery {date}.':
    '<b>{store}</b> {date} 배송의 상차 담당입니다.',
  'Your order for {date} is expected at <b>{time}</b>.':
    '{date} 주문은 <b>{time}</b>에 도착할 예정입니다.',
  'A store confirmed a payment of <b>{amount} won</b>. Review it in Finance.':
    '매장이 <b>{amount}원</b> 입금을 확인했습니다. 정산에서 검토하세요.',
  'Your payment of <b>{amount} won</b> was approved.': '<b>{amount}원</b> 입금이 승인되었습니다.',
  'Your payment of <b>{amount} won</b> was not approved: {reason}':
    '<b>{amount}원</b> 입금이 승인되지 않았습니다: {reason}',
  'Your supplier logged a payment of <b>{amount} won</b>. It counts in your balance now.':
    '공급업체가 <b>{amount}원</b> 입금을 기록했습니다. 지금 잔액에 반영됩니다.',
  'Your supplier changed a payment from <b>{was} won</b> to <b>{amount} won</b>. It counts in your balance now.':
    '공급업체가 입금을 <b>{was}원</b>에서 <b>{amount}원</b>으로 수정했습니다. 지금 잔액에 반영됩니다.',
  'Your supplier withdrew a payment of <b>{amount} won</b>. It no longer counts in your balance.':
    '공급업체가 <b>{amount}원</b> 입금 기록을 철회했습니다. 더 이상 잔액에 반영되지 않습니다.',
  'The bakery logged a payment of <b>{amount} won</b>. Confirm it in Finance.':
    '베이커리가 <b>{amount}원</b> 입금을 기록했습니다. 정산에서 확인하세요.',
  'The bakery changed a payment of <b>{amount} won</b>. Confirm it in Finance.':
    '베이커리가 <b>{amount}원</b> 입금 기록을 수정했습니다. 정산에서 확인하세요.',
  'A store confirmed the payment of <b>{amount} won</b> you logged.':
    '매장가 기록하신 <b>{amount}원</b> 입금을 확인했습니다.',
  'A store did not confirm the payment of <b>{amount} won</b> you logged: {reason}':
    '매장가 기록하신 <b>{amount}원</b> 입금을 확인하지 않았습니다: {reason}',
  'A payment of <b>{amount} won</b> was reversed: {reason}':
    '<b>{amount}원</b> 입금이 취소되었습니다: {reason}',
  'Settlement {start} to {end} is closed. Balance: <b>{amount} won</b>':
    '{start}~{end} 정산이 마감되었습니다. 잔액: <b>{amount}원</b>',
  'Delivery for <b>{date}</b> is done. Please confirm it.':
    '<b>{date}</b> 배송이 완료되었습니다. 확인해 주세요.',
  'A store asked to change a delivery.': '매장이 배송 변경을 요청했습니다.',
  '{name} ended their shift outside the bakery (about {distance} m away).':
    '{name}님이 빵집 밖에서 근무를 종료했습니다 (약 {distance}m 거리).',
  '{name} paused outside the bakery (about {distance} m away).':
    '{name}님이 빵집 밖에서 휴식을 시작했습니다 (약 {distance}m 거리).',
  '{name} resumed outside the bakery (about {distance} m away).':
    '{name}님이 빵집 밖에서 근무를 다시 시작했습니다 (약 {distance}m 거리).',
  '{name} logged <b>{quantity} {product}</b> with you on {date}; you logged {logged}. Which is right?':
    '{name}님이 {date}에 함께 만든 <b>{product} {quantity}개</b>를 기록했습니다. 내 기록은 {logged}개입니다. 어느 쪽이 맞나요?',
  'Your team’s <b>{product}</b> for {date} counts as <b>{quantity}</b>.':
    '{date} 팀의 <b>{product}</b>는 <b>{quantity}개</b>로 계산됩니다.',
  'Your delivery change was approved.': '배송 변경이 승인되었습니다.',
  'Your delivery change was not approved.': '배송 변경이 승인되지 않았습니다.',
  'New delivery time: about <b>{start}–{end}</b>': '새 배송 시간: 약 <b>{start}–{end}</b>',
  'You came to work. Start shift': '출근했어요. 근무를 시작하세요',
  'Reset your Haydar Systems password': 'Haydar Systems 비밀번호 재설정',
  'Hello {name},\n\nSomeone asked to reset the password of your Haydar Systems account. To choose a new password, open this link within {minutes} minutes:\n\n{link}\n\nIf it was not you, ignore this email: your password stays the same.':
    '{name}님, 안녕하세요.\n\nHaydar Systems 계정의 비밀번호 재설정 요청이 있었습니다. 새 비밀번호를 정하려면 {minutes}분 안에 이 링크를 여세요:\n\n{link}\n\n본인이 요청하지 않았다면 이 이메일을 무시하세요. 비밀번호는 바뀌지 않습니다.',
  'Your Haydar Systems password was changed': 'Haydar Systems 비밀번호가 변경되었습니다',
  'Hello {name},\n\nThe password of your Haydar Systems account was just changed with a reset link, and you were signed out everywhere. If it was not you, reset your password again and tell your admin.':
    '{name}님, 안녕하세요.\n\n재설정 링크로 Haydar Systems 계정의 비밀번호가 방금 변경되었고 모든 기기에서 로그아웃되었습니다. 본인이 아니라면 비밀번호를 다시 재설정하고 관리자에게 알려 주세요.',
  // Decided 2026-12-03: the bot in Telegram groups.
  '<b>Haydar bot in this group</b>': '<b>이 그룹의 Haydar 봇</b>',
  'To order, send one product per line:': '주문하려면 한 줄에 상품 하나씩 보내세요:',
  'Add a date on the first line to order for another day: {example}':
    '다른 날짜로 주문하려면 첫 줄에 날짜를 적으세요: {example}',
  'Only store admins who connected their Telegram in the app (Settings) can order.':
    '앱(설정)에서 텔레그램을 연결한 매장 관리자만 주문할 수 있습니다.',
  'A bakery admin connects this group in Haydar: Settings → Telegram groups.':
    '베이커리 관리자가 Haydar에서 이 그룹을 연결합니다: 설정 → 텔레그램 그룹.',
  '<b>Order for {date}</b>': '<b>{date} 주문</b>',
  '{name}, press Confirm to send this order.': '{name}님, 확인을 눌러 이 주문을 보내세요.',
  '🚚 <b>Delivery completed</b>': '🚚 <b>배송 완료</b>',
  '☑️ <b>Delivery confirmed by the store</b>': '☑️ <b>매장이 배송을 확인했습니다</b>',
  '✏️ <b>Delivery correction asked</b>': '✏️ <b>배송 수정 요청</b>',
  '✅ <b>Delivery correction approved</b>': '✅ <b>배송 수정 승인</b>',
  '↩️ <b>Delivery correction rejected</b>': '↩️ <b>배송 수정 거절</b>',
  'Asked by the bakery': '베이커리의 요청',
  'Asked by the store': '매장의 요청',
  Reason: '사유',
  'The delivery stays as it was.': '배송은 그대로 유지됩니다.',
  'not ordered': '주문 외',
  'of {ordered} ordered': '(주문 {ordered})',
  'Total: {delivered} delivered, {ordered} ordered': '합계: 배송 {delivered}, 주문 {ordered}',
  'This chat was disconnected from Haydar.': '이 채팅은 Haydar에서 연결 해제되었습니다.',
  '🧾 New order <b>#{number}</b> from <b>{store}</b>':
    '🧾 <b>{store}</b>의 새 주문 <b>#{number}</b>',
  '✏️ Order <b>#{number}</b> from <b>{store}</b> was changed':
    '✏️ <b>{store}</b>의 주문 <b>#{number}</b>이(가) 변경되었습니다',
  '❌ Order <b>#{number}</b> from <b>{store}</b> was cancelled':
    '❌ <b>{store}</b>의 주문 <b>#{number}</b>이(가) 취소되었습니다',
  'Pickup: <b>{day}</b>': '수령일: <b>{day}</b>',
  pcs: '개',
  box: '박스',
  'Note: {note}': '메모: {note}',
  'Out of stock or a different price? Mark it on the order link below.':
    '재고가 없거나 가격이 다른가요? 아래 주문 링크에서 표시해 주세요.',
  'Open the order': '주문 열기',
  'Connected: <b>{store}</b> → <b>{supplier}</b>.': '연결됨: <b>{store}</b> → <b>{supplier}</b>.',
  "This store's orders for this supplier are posted here.":
    '이 매장이 이 공급업체에 넣는 주문이 여기에 게시됩니다.',
  'This code has expired. Make a new one in Haydar: Settings → Telegram groups.':
    '이 코드는 만료되었습니다. Haydar에서 새로 만드세요: 설정 → 텔레그램 그룹.',
  'Connected to <b>{bakery}</b> for <b>{contractor}</b>.':
    '<b>{contractor}</b>용으로 <b>{bakery}</b>에 연결되었습니다.',
  "Here the store's admins write their orders as usual and confirm them with one tap, and its deliveries are posted.":
    '여기에서 매장 관리자가 평소처럼 주문을 쓰고 한 번 눌러 확인하며, 배송 내역이 게시됩니다.',
  'Connected to <b>{bakery}</b>.': '<b>{bakery}</b>에 연결되었습니다.',
  "Every store's deliveries are posted here.": '모든 매장의 배송 내역이 여기에 게시됩니다.',
  'Send /help to see how to order.': '주문 방법은 /help 를 보내 확인하세요.',
  'Only the store’s admins can order.': '매장 관리자만 주문할 수 있습니다.',
  'No number: {line}': '수량 없음: {line}',
  'Not found: {name}': '찾을 수 없음: {name}',
  'Which one? {name}: {options}': '어느 것인가요? {name}: {options}',
  'Products you can order:': '주문 가능한 상품:',
  'Nothing was ordered. Send /order again.': '주문되지 않았습니다. /order 를 다시 보내세요.',
  Confirm: '확인',
  Cancel: '취소',
  'This order was already answered.': '이 주문은 이미 처리되었습니다.',
  'Order for {date} cancelled. Nothing was sent.':
    '{date} 주문이 취소되었습니다. 아무것도 보내지 않았습니다.',
  'This order expired. Send /order again.': '이 주문은 만료되었습니다. /order 를 다시 보내세요.',
  '<b>Order placed for {date}</b>': '<b>{date} 주문 완료</b>',
  'There is already an order for {date}. Change it in the Haydar app.':
    '{date} 주문이 이미 있습니다. Haydar 앱에서 변경하세요.',
  'Something went wrong. Nothing was ordered.': '문제가 발생했습니다. 주문되지 않았습니다.',
  'Not ordered.': '주문되지 않음.',
  'Not in the product list, not ordered: {names}': '상품 목록에 없어 주문하지 않음: {names}',
  'Or just write your order here as usual: I read it and reply with Confirm.':
    '또는 평소처럼 여기에 주문을 쓰세요. 읽고 확인 버튼으로 답합니다.',
  'A client sent a transfer of <b>{amount} won</b> to check.':
    '고객이 확인할 <b>{amount}원</b> 송금을 보냈습니다.',
  'The bank SMS did not confirm a transfer of <b>{amount} won</b> (sender {sender}). The client added a screenshot and may leave on a waiting pass: check it by hand.':
    '은행 문자로 <b>{amount}원</b> 송금(보낸 사람 {sender})이 확인되지 않았습니다. 고객이 스크린샷을 올렸고 대기 패스로 나갈 수 있습니다. 직접 확인하세요.',
  'A transfer of <b>{amount} won</b> was approved, but the depositor {depositor} differs from {sender}.':
    '<b>{amount}원</b> 송금이 승인되었지만 입금자 {depositor} 이름이 {sender}와 다릅니다.',
  'A transfer of <b>{amount} won</b> was approved, but the deposit was <b>{paid} won</b> (depositor {depositor}, order name {sender}).':
    '<b>{amount}원</b> 송금이 승인되었지만 입금은 <b>{paid}원</b>이었습니다 (입금자 {depositor}, 주문자 이름 {sender}).',
  'A client cancelled an order for pickup.': '고객이 픽업 주문을 취소했습니다.',
  'A client ordered for pickup. Open Handheld checkout.':
    '고객이 픽업 주문을 했습니다. 휴대용 계산을 여세요.',
  'Your order is ready to pick up.': '주문하신 상품이 준비되었습니다. 픽업하세요.',
  'The store could not take your pickup order: {reason}':
    '매장에서 픽업 주문을 받지 못했습니다: {reason}',
  'The store could not take your pickup order.': '매장에서 픽업 주문을 받지 못했습니다.',
  'What you asked for is in the store now: {text}': '요청하신 상품이 매장에 들어왔습니다: {text}',
  'The store will not bring in {text}: {note}': '매장에서 {text} 상품을 들여오지 않습니다: {note}',
  'The store will not bring in {text}.': '매장에서 {text} 상품을 들여오지 않습니다.',
  'A client took <b>{amount} won</b> of items to pay later, by {day}.':
    '고객이 <b>{amount}원</b>어치 상품을 가져가고 {day}까지 결제하기로 했습니다.',
  'A reminder: please send <b>{amount} won</b> to {store} today for the items you took.':
    '알림: 가져가신 상품 값 <b>{amount}원</b>을 오늘 {store}에 보내 주세요.',
  'The store marked your <b>{amount} won</b> as paid. Thank you.':
    '매장이 <b>{amount}원</b>을 결제 완료로 표시했습니다. 감사합니다.',
  'The store closed your Pay later purchase of <b>{amount} won</b>. You owe nothing for it.':
    '매장이 <b>{amount}원</b> 나중에 결제 건을 종료했습니다. 내실 금액이 없습니다.',
  'A client asked for a refund.': '고객이 환불을 요청했습니다.',
  'A coupon of <b>{amount} won</b> was approved by a bank SMS, but the deposit was <b>{paid} won</b> (depositor {depositor}). Glance at it in Payments → Coupons.':
    '<b>{amount}원</b> 쿠폰이 은행 문자로 승인되었지만 입금은 <b>{paid}원</b>이었습니다 (입금자 {depositor}). 입금 → 쿠폰에서 확인하세요.',
  'A coupon of <b>{amount} won</b> was approved by a bank SMS, but the depositor {depositor} differs from {sender}. Glance at it in Payments → Coupons.':
    '<b>{amount}원</b> 쿠폰이 은행 문자로 승인되었지만 입금자 {depositor} 이름이 {sender}와 다릅니다. 입금 → 쿠폰에서 확인하세요.',
  'A shopper scanned a barcode that is not in your products: <b>{code}</b>. Open it to register the product.':
    '고객이 상품에 없는 바코드를 스캔했습니다: <b>{code}</b>. 열어서 상품을 등록하세요.',
  'New message from {name}: {preview}': '{name}님의 새 메시지: {preview}',
  'Your transfer of <b>{amount} won</b> was approved. Your pass is ready, and you earned {points} points.':
    '<b>{amount}원</b> 송금이 승인되었습니다. 이용권이 준비되었고 {points}포인트가 적립되었습니다.',
  'Your transfer of <b>{amount} won</b> was approved. Your pass is ready.':
    '<b>{amount}원</b> 송금이 승인되었습니다. 이용권이 준비되었습니다.',
  'Your transfer of <b>{amount} won</b> was not approved: {reason}':
    '<b>{amount}원</b> 송금이 승인되지 않았습니다: {reason}',
  'Your transfer of <b>{amount} won</b> was not approved.':
    '<b>{amount}원</b> 송금이 승인되지 않았습니다.',
  'Your coupon of <b>{value} won</b> is ready to use.':
    '<b>{value}원</b> 쿠폰을 사용할 수 있습니다.',
  'Your coupon payment of <b>{amount} won</b> was not approved: {reason}':
    '<b>{amount}원</b> 쿠폰 결제가 승인되지 않았습니다: {reason}',
  'Your coupon payment of <b>{amount} won</b> was not approved.':
    '<b>{amount}원</b> 쿠폰 결제가 승인되지 않았습니다.',
  'Your refund was approved.': '환불이 승인되었습니다.',
  'Your refund was not approved: {reason}': '환불이 승인되지 않았습니다: {reason}',
  'Your refund was not approved.': '환불이 승인되지 않았습니다.',
  'New message from the store: {preview}': '매장의 새 메시지: {preview}',
  'You got <b>{points} points</b>. You now have {balance}.':
    '<b>{points}포인트</b>가 적립되었습니다. 현재 {balance}포인트입니다.',
  'This bot sends your Haydar notifications.\n\nTo connect, open <b>Settings</b> in the Haydar app and press <b>Connect Telegram</b>.\nSend /stop to stop the messages.':
    '이 봇은 Haydar 알림을 보냅니다.\n\n연결하려면 Haydar 앱에서 <b>설정</b>을 열고 <b>텔레그램 연결</b>을 누르세요.\n메시지를 멈추려면 /stop 을 보내세요.',
  'This link has expired. Press <b>Connect Telegram</b> in the Haydar app again.':
    '이 링크는 만료되었습니다. Haydar 앱에서 <b>텔레그램 연결</b>을 다시 누르세요.',
  'Connected to Haydar as <b>{name}</b>. Your notifications will arrive here.\nSend /stop to stop them.':
    '<b>{name}</b>(으)로 Haydar에 연결되었습니다. 알림이 여기로 옵니다.\n멈추려면 /stop 을 보내세요.',
  'This link was already used.': '이 링크는 이미 사용되었습니다.',
  'Stopped. Connect again from Settings in the Haydar app.':
    '중지되었습니다. Haydar 앱의 설정에서 다시 연결하세요.',
  'Disconnected from Haydar. You will not get messages here any more.':
    'Haydar 연결이 해제되었습니다. 더 이상 여기로 메시지가 오지 않습니다.',
  // Decided 2026-12-11 (owner): one chat may serve a client account and a store account.
  'This account was disconnected. Your other Haydar account still sends its messages here.':
    '이 계정의 연결이 해제되었습니다. 다른 Haydar 계정의 메시지는 계속 여기로 옵니다.',
  HayPay: '하이페이',
  'Open HayPay': '하이페이 열기',
  'Store app': '매장 앱',
  // Decided 2026-12-10 (owner): the store bot in distributors' groups and channels.
  'This bot posts deliveries and the catalog of a Haydar supplier. To connect this chat, make a code in Haydar: Organization → Telegram groups and channels.':
    '이 봇은 Haydar 공급업체의 배송과 카탈로그를 게시합니다. 이 채팅을 연결하려면 Haydar의 조직 → 텔레그램 그룹과 채널에서 코드를 만드세요.',
  'Open the catalog': '카탈로그 열기',
  Catalog: '카탈로그',
  'No products to show right now.': '지금 보여줄 상품이 없습니다.',
  // Decided 2026-12-12 (owner): Add by email on the Staff page.
  'You are invited to {org} on Haydar Systems': 'Haydar Systems의 {org}에 초대되었습니다',
  'Hello,\n\n{name} invited you to join {org} on Haydar Systems as {role}. To accept, open this link within {days} days, then sign up or sign in with this email address:\n\n{link}\n\nIf you did not expect this, ignore this email.':
    '안녕하세요.\n\n{name}님이 Haydar Systems의 {org}에 {role}(으)로 초대했습니다. 수락하려면 {days}일 안에 이 링크를 열고 이 이메일 주소로 가입하거나 로그인하세요:\n\n{link}\n\n예상하지 못한 메일이라면 무시하세요.',
  'You were added to {org} on Haydar Systems': 'Haydar Systems의 {org}에 추가되었습니다',
  'Hello {person},\n\n{name} added you to {org} on Haydar Systems as {role}. Sign in to start. If you belong to more than one organization, switch to {org} at the top of the app.':
    '{person}님, 안녕하세요.\n\n{name}님이 Haydar Systems의 {org}에 {role}(으)로 추가했습니다. 로그인해서 시작하세요. 여러 조직에 속해 있다면 앱 위쪽에서 {org}(으)로 전환하세요.',
  'an admin': '관리자',
  'a manager': '매니저',
  'a staff member': '직원',
};

const UZ: Record<string, string> = {
  '{store} gave you a membership until {day}. You see member prices now.':
    '{store} sizga {day}gacha aʼzolik berdi. Endi aʼzolar narxini koʻrasiz.',
  'Your membership at {store} ends on {day}. It does not renew by itself.':
    '{store}dagi aʼzoligingiz {day}da tugaydi. U oʻzi uzaymaydi.',
  '{store} ended your membership: {reason}. <b>{amount} won</b> went back to your coupon balance.':
    '{store} aʼzoligingizni tugatdi: {reason}. <b>{amount} von</b> kupon balansingizga qaytdi.',
  '{store} ended your membership: {reason}.': '{store} aʼzoligingizni tugatdi: {reason}.',
  // Store platform M5: the system admin's words go in the holes untranslated.
  '<b>{title}</b>\n{body}': '<b>{title}</b>\n{body}',
  // Store platform M3: stock expiry alerts.
  '{item}: {quantity} expire on {date} ({days} days left)':
    '{item}: {quantity} dona {date} kuni muddati tugaydi ({days} kun qoldi)',
  '{item}: {quantity} expired on {date}': '{item}: {quantity} donaning muddati {date} kuni tugadi',
  'Running out: {items}. {n} to order in all.':
    'Tugayapti: {items}. Jami {n} ta buyurtma qilinadi.',
  'Near expiry: {near} within {days} days, {expired} already expired.':
    'Muddati yaqin: {days} kun ichida {near} ta, muddati o‘tgan {expired} ta.',
  'Delivery from {supplier} ({date}) needs items chosen to go into stock: {items}':
    "{supplier} yetkazmasini ({date}) omborga qo'shish uchun mahsulotlarni tanlang: {items}",
  'New task: <b>{title}</b>\nDue {due}': 'Yangi vazifa: <b>{title}</b>\nMuddat {due}',
  'New task: <b>{title}</b>': 'Yangi vazifa: <b>{title}</b>',
  'Task done with a photo: <b>{title}</b>': 'Vazifa surat bilan bajarildi: <b>{title}</b>',
  'Done on their own, with a photo: <b>{title}</b>':
    "O'z xohishi bilan bajarildi, surat bilan: <b>{title}</b>",
  '{name} logged that they made nothing on {date}.':
    '{name} {date} kuni hech narsa qilmaganini qayd etdi.',
  'A store applied to order from you.': 'Doʻkon sizdan buyurtma berish uchun ariza berdi.',
  'Someone applied to join as an employee.': 'Kimdir xodim sifatida qoʻshilish uchun ariza berdi.',
  'Not done by {date}: <b>{title}</b> ({who})': '{date} gacha bajarilmadi: <b>{title}</b> ({who})',
  '<b>{name}</b> applied to join as an employee.':
    '<b>{name}</b> xodim sifatida qoʻshilish uchun ariza berdi.',
  'for {date}': '{date} uchun',
  'by {name}': '{name} tomonidan',
  '<b>{name}</b> applied to order from you as a store.':
    '<b>{name}</b> doʻkon sifatida buyurtma berish uchun ariza berdi.',
  'Your application was approved. You can sign in and start.':
    'Arizangiz tasdiqlandi. Kirib, ishni boshlashingiz mumkin.',
  'Your application was not approved.': 'Arizangiz tasdiqlanmadi.',
  '<b>{name}</b> was deleted by its owner. It can be restored within 30 days.':
    '<b>{name}</b> egasi tomonidan oʻchirildi. Uni 30 kun ichida tiklash mumkin.',
  'Ingredient order: <b>{name}</b> × {quantity} packs':
    'Masalliq buyurtmasi: <b>{name}</b> × {quantity} qadoq',
  'An ingredient order was bought. Check it when it arrives.':
    'Masalliq buyurtmasi sotib olindi. Kelganda tekshiring.',
  'Arrived and ready to use: <b>{name}</b> × {quantity} packs':
    'Keldi, ishlatsa boʻladi: <b>{name}</b> × {quantity} qadoq',
  'Order today: <b>{name}</b>': 'Bugun buyurtma qiling: <b>{name}</b>',
  'Ingredient order changed: <b>{name}</b> {from} → {quantity} packs':
    'Masalliq buyurtmasi oʻzgardi: <b>{name}</b> {from} → {quantity} qadoq',
  'Reminder: <b>{name}</b> × {quantity} packs is still not bought':
    'Eslatma: <b>{name}</b> × {quantity} qadoq hali sotib olinmagan',
  '{emoji} on your task <b>{title}</b>': 'Vazifangiz <b>{title}</b> uchun {emoji}',
  'Comment on <b>{title}</b>: {text}': '<b>{title}</b> boʻyicha izoh: {text}',
  'A store placed an order.': 'Doʻkon buyurtma berdi.',
  '<b>{name}</b> asks you to confirm what was owed on {date}: <b>{amount} won</b>.':
    '<b>{name}</b> {date} kungi qarzni tasdiqlashingizni so‘rayapti: <b>{amount} von</b>.',
  '<b>{name}</b> confirmed what was owed on {date}: <b>{amount} won</b>.':
    '<b>{name}</b> {date} kungi qarzni tasdiqladi: <b>{amount} von</b>.',
  '<b>{name}</b> asks you to look after its list of your products. Open it to accept.':
    '<b>{name}</b> mahsulotlaringiz ro‘yxatini yuritishingizni so‘rayapti. Qabul qilish uchun oching.',
  '<b>{name}</b> now looks after its list in your Suppliers.':
    '<b>{name}</b> endi o‘z ro‘yxatini yuritadi.',
  '<b>{name}</b> did not take over its list. You manage it as before.':
    '<b>{name}</b> ro‘yxatini olmadi. Uni avvalgidek o‘zingiz yuritasiz.',
  '<b>{name}</b> took back its list. You no longer see it.':
    '<b>{name}</b> ro‘yxatini qaytarib oldi. U sizga endi ko‘rinmaydi.',
  '<b>{name}</b> no longer looks after its list. You manage it again; nothing was removed.':
    '<b>{name}</b> endi ro‘yxatini yuritmaydi. Uni yana o‘zingiz yuritasiz, hech narsa o‘chirilmadi.',
  '<b>{name}</b> changed a price: {item}, {from} → <b>{to}</b> won.':
    '<b>{name}</b> narxni o‘zgartirdi: {item}, {from} → <b>{to}</b> von.',
  '<b>{store}</b> placed order #{number}, pickup {date}.':
    '<b>{store}</b> #{number} buyurtmani berdi, olib ketish {date}.',
  '<b>{store}</b> changed order #{number}, pickup {date}.':
    '<b>{store}</b> #{number} buyurtmani o‘zgartirdi, olib ketish {date}.',
  '<b>{store}</b> cancelled order #{number}.': '<b>{store}</b> #{number} buyurtmani bekor qildi.',
  'A store disconnected from you: <b>{name}</b>. Old orders and payments stay.':
    'Doʻkon siz bilan aloqani uzdi: <b>{name}</b>. Eski buyurtmalar va toʻlovlar saqlanadi.',
  'Your order was changed by the bakery.': 'Novvoyxona buyurtmangizni oʻzgartirdi.',
  'Your supplier confirmed your order.': 'Yetkazib beruvchi buyurtmangizni tasdiqladi.',
  'A stock count is waiting for your approval.': 'Ombor sanog‘i tasdiqlashingizni kutmoqda.',
  'Your stock count was approved.': 'Ombor sanog‘ingiz tasdiqlandi.',
  'Your stock count was rejected. Please count again.':
    'Ombor sanog‘ingiz rad etildi. Iltimos, qayta sanang.',
  '<b>{name}</b>, {date}: {message}': '<b>{name}</b>, {date}: {message}',
  'Your shift correction for <b>{date}</b> was approved.':
    '<b>{date}</b> smenasi uchun tuzatish tasdiqlandi.',
  'Your shift correction for <b>{date}</b> was not approved.':
    '<b>{date}</b> smenasi uchun tuzatish tasdiqlanmadi.',
  'A store asked to change an order.': 'Doʻkon buyurtmani oʻzgartirishni soʻradi.',
  'Your order change was accepted.': 'Buyurtmadagi oʻzgartirishingiz qabul qilindi.',
  'Change accepted: <b>{product}</b> now {quantity}':
    'Oʻzgarish qabul qilindi: <b>{product}</b> endi {quantity}',
  'Change not accepted: <b>{product}</b>': 'Oʻzgarish qabul qilinmadi: <b>{product}</b>',
  '<b>{seller}</b> asks for payment: the delivery of {date} came to <b>{amount} won</b>. You owe <b>{due} won</b> in total.':
    '<b>{seller}</b> toʻlov soʻramoqda: {date} yetkazmasi <b>{amount} von</b>. Jami <b>{due} von</b> qarzingiz bor.',
  'Reminder from <b>{seller}</b>: you owe <b>{due} won</b>. Pay and confirm it in Payments.':
    '<b>{seller}</b>dan eslatma: <b>{due} von</b> qarzingiz bor. Toʻlang va Toʻlovlar boʻlimida tasdiqlang.',
  'Time to order from <b>{seller}</b> for {date}. Orders close on {day} at {time}; your usual order is ready to check.':
    '<b>{seller}</b>dan {date} uchun buyurtma berish vaqti. Buyurtmalar {day} kuni soat {time} da yopiladi; odatiy buyurtmangiz tekshirishga tayyor.',
  'Time to order from <b>{seller}</b> for {date}. Orders close at {time}; your usual order is ready to check.':
    '<b>{seller}</b>dan {date} uchun buyurtma berish vaqti. Buyurtmalar soat {time} da yopiladi; odatiy buyurtmangiz tekshirishga tayyor.',
  'Your delivery from <b>{seller}</b> is today, expected at {time}.':
    '<b>{seller}</b>dan yetkazma bugun, soat {time} da kutilmoqda.',
  'Reminder: order from <b>{supplier}</b> today. Your usual order is ready to check.':
    'Eslatma: bugun <b>{supplier}</b>dan buyurtma bering. Odatdagi buyurtmangiz tekshirishga tayyor.',
  'Reminder: you owe <b>{supplier}</b> <b>{due} won</b>.':
    'Eslatma: <b>{supplier}</b>ga <b>{due} von</b> qarzingiz bor.',
  'No tax invoice from <b>{supplier}</b> for {month} yet. Ask for it.':
    '<b>{supplier}</b>dan {month} uchun soliq hisob-fakturasi hali yo‘q. Uni so‘rang.',
  'Your delivery from <b>{seller}</b> is today.': '<b>{seller}</b>dan yetkazma bugun.',
  'Your standing order from <b>{seller}</b> for {date} is ready. Check it and place it before {time}.':
    '<b>{seller}</b>dan {date} uchun doimiy buyurtmangiz tayyor. Uni tekshirib, soat {time} dan oldin bering.',
  'You are the driver for <b>{store}</b>, delivery {date}.':
    'Siz <b>{store}</b> uchun {date} yetkazmasining haydovchisisiz.',
  'You are the loader for <b>{store}</b>, delivery {date}.':
    'Siz <b>{store}</b> uchun {date} yetkazmasining yuk ortuvchisisiz.',
  'Your order for {date} is expected at <b>{time}</b>.':
    '{date} buyurtmangiz soat <b>{time}</b> da yetib kelishi kutilmoqda.',
  'A store confirmed a payment of <b>{amount} won</b>. Review it in Finance.':
    'Doʻkon <b>{amount} von</b> toʻlovni tasdiqladi. Uni Moliya boʻlimida koʻrib chiqing.',
  'Your payment of <b>{amount} won</b> was approved.':
    '<b>{amount} von</b> toʻlovingiz tasdiqlandi.',
  'Your payment of <b>{amount} won</b> was not approved: {reason}':
    '<b>{amount} von</b> toʻlovingiz tasdiqlanmadi: {reason}',
  'Your supplier logged a payment of <b>{amount} won</b>. It counts in your balance now.':
    'Yetkazib beruvchi <b>{amount} von</b> toʻlovni qayd etdi. U hozir balansingizda hisoblanadi.',
  'Your supplier changed a payment from <b>{was} won</b> to <b>{amount} won</b>. It counts in your balance now.':
    'Yetkazib beruvchi toʻlovni <b>{was} von</b>dan <b>{amount} von</b>ga oʻzgartirdi. U hozir balansingizda hisoblanadi.',
  'Your supplier withdrew a payment of <b>{amount} won</b>. It no longer counts in your balance.':
    'Yetkazib beruvchi <b>{amount} von</b> toʻlovni qaytarib oldi. U endi balansingizda hisoblanmaydi.',
  'The bakery logged a payment of <b>{amount} won</b>. Confirm it in Finance.':
    'Novvoyxona <b>{amount} von</b> toʻlovni qayd etdi. Uni Moliya boʻlimida tasdiqlang.',
  'The bakery changed a payment of <b>{amount} won</b>. Confirm it in Finance.':
    'Novvoyxona <b>{amount} von</b> toʻlovni oʻzgartirdi. Uni Moliya boʻlimida tasdiqlang.',
  'A store confirmed the payment of <b>{amount} won</b> you logged.':
    'Doʻkon siz qayd etgan <b>{amount} von</b> toʻlovni tasdiqladi.',
  'A store did not confirm the payment of <b>{amount} won</b> you logged: {reason}':
    'Doʻkon siz qayd etgan <b>{amount} von</b> toʻlovni tasdiqlamadi: {reason}',
  'A payment of <b>{amount} won</b> was reversed: {reason}':
    '<b>{amount} von</b> toʻlov bekor qilindi: {reason}',
  'Settlement {start} to {end} is closed. Balance: <b>{amount} won</b>':
    '{start} – {end} hisob-kitobi yopildi. Qoldiq: <b>{amount} von</b>',
  'Delivery for <b>{date}</b> is done. Please confirm it.':
    '<b>{date}</b> yetkazishi bajarildi. Iltimos, tasdiqlang.',
  'A store asked to change a delivery.': 'Doʻkon yetkazishni oʻzgartirishni soʻradi.',
  '{name} ended their shift outside the bakery (about {distance} m away).':
    '{name} smenani novvoyxonadan tashqarida tugatdi (taxminan {distance} m uzoqda).',
  '{name} paused outside the bakery (about {distance} m away).':
    '{name} novvoyxonadan tashqarida tanaffus qildi (taxminan {distance} m uzoqda).',
  '{name} resumed outside the bakery (about {distance} m away).':
    '{name} novvoyxonadan tashqarida ishni davom ettirdi (taxminan {distance} m uzoqda).',
  '{name} logged <b>{quantity} {product}</b> with you on {date}; you logged {logged}. Which is right?':
    '{name} {date} kuni siz bilan <b>{quantity} ta {product}</b> yozdi; siz {logged} ta yozgansiz. Qaysi biri toʻgʻri?',
  'Your team’s <b>{product}</b> for {date} counts as <b>{quantity}</b>.':
    'Jamoangizning {date} kungi <b>{product}</b> mahsuloti <b>{quantity} ta</b> deb hisoblanadi.',
  'Your delivery change was approved.': 'Yetkazishdagi oʻzgartirishingiz tasdiqlandi.',
  'Your delivery change was not approved.': 'Yetkazishdagi oʻzgartirishingiz tasdiqlanmadi.',
  'New delivery time: about <b>{start}–{end}</b>':
    'Yangi yetkazish vaqti: taxminan <b>{start}–{end}</b>',
  'You came to work. Start shift': 'Ishga keldingiz. Smenani boshlang',
  'Reset your Haydar Systems password': 'Haydar Systems parolini tiklash',
  'Hello {name},\n\nSomeone asked to reset the password of your Haydar Systems account. To choose a new password, open this link within {minutes} minutes:\n\n{link}\n\nIf it was not you, ignore this email: your password stays the same.':
    'Salom, {name}.\n\nHaydar Systems hisobingiz parolini tiklash soʻraldi. Yangi parol tanlash uchun ushbu havolani {minutes} daqiqa ichida oching:\n\n{link}\n\nAgar bu siz boʻlmasangiz, bu xatni eʼtiborsiz qoldiring: parolingiz oʻzgarmaydi.',
  'Your Haydar Systems password was changed': 'Haydar Systems parolingiz oʻzgartirildi',
  'Hello {name},\n\nThe password of your Haydar Systems account was just changed with a reset link, and you were signed out everywhere. If it was not you, reset your password again and tell your admin.':
    'Salom, {name}.\n\nHaydar Systems hisobingiz paroli hozirgina tiklash havolasi orqali oʻzgartirildi va siz barcha qurilmalardan chiqarildingiz. Agar bu siz boʻlmasangiz, parolni yana tiklang va adminingizga xabar bering.',
  // Decided 2026-12-03: the bot in Telegram groups.
  '<b>Haydar bot in this group</b>': '<b>Bu guruhdagi Haydar boti</b>',
  'To order, send one product per line:':
    'Buyurtma berish uchun har qatorga bitta mahsulot yozing:',
  'Add a date on the first line to order for another day: {example}':
    'Boshqa kunga buyurtma uchun birinchi qatorga sanani yozing: {example}',
  'Only store admins who connected their Telegram in the app (Settings) can order.':
    'Faqat ilovada (Sozlamalar) Telegramini ulagan doʻkon adminlari buyurtma bera oladi.',
  'A bakery admin connects this group in Haydar: Settings → Telegram groups.':
    'Nonvoyxona admini bu guruhni Haydarda ulaydi: Sozlamalar → Telegram guruhlari.',
  '<b>Order for {date}</b>': '<b>{date} uchun buyurtma</b>',
  '{name}, press Confirm to send this order.':
    '{name}, buyurtmani yuborish uchun Tasdiqlash tugmasini bosing.',
  '🚚 <b>Delivery completed</b>': '🚚 <b>Yetkazib berildi</b>',
  '☑️ <b>Delivery confirmed by the store</b>': '☑️ <b>Doʻkon yetkazib berishni tasdiqladi</b>',
  '✏️ <b>Delivery correction asked</b>': '✏️ <b>Yetkazib berishni tuzatish soʻraldi</b>',
  '✅ <b>Delivery correction approved</b>': '✅ <b>Tuzatish tasdiqlandi</b>',
  '↩️ <b>Delivery correction rejected</b>': '↩️ <b>Tuzatish rad etildi</b>',
  'Asked by the bakery': 'Nonvoyxona soʻradi',
  'Asked by the store': 'Doʻkon soʻradi',
  Reason: 'Sabab',
  'The delivery stays as it was.': 'Yetkazib berish oʻzgarishsiz qoladi.',
  'not ordered': 'buyurtmada yoʻq',
  'of {ordered} ordered': '(buyurtma {ordered})',
  'Total: {delivered} delivered, {ordered} ordered':
    'Jami: {delivered} yetkazildi, {ordered} buyurtma qilingan',
  'This chat was disconnected from Haydar.': 'Bu chat Haydardan uzildi.',
  '🧾 New order <b>#{number}</b> from <b>{store}</b>':
    '🧾 <b>{store}</b> dan yangi buyurtma <b>#{number}</b>',
  '✏️ Order <b>#{number}</b> from <b>{store}</b> was changed':
    '✏️ <b>{store}</b> buyurtmasi <b>#{number}</b> o‘zgartirildi',
  '❌ Order <b>#{number}</b> from <b>{store}</b> was cancelled':
    '❌ <b>{store}</b> buyurtmasi <b>#{number}</b> bekor qilindi',
  'Pickup: <b>{day}</b>': 'Olib ketish: <b>{day}</b>',
  pcs: 'dona',
  box: 'quti',
  'Note: {note}': 'Izoh: {note}',
  'Out of stock or a different price? Mark it on the order link below.':
    'Mahsulot yo‘qmi yoki narx boshqami? Quyidagi buyurtma havolasida belgilang.',
  'Open the order': 'Buyurtmani ochish',
  'Connected: <b>{store}</b> → <b>{supplier}</b>.': 'Ulandi: <b>{store}</b> → <b>{supplier}</b>.',
  "This store's orders for this supplier are posted here.":
    'Bu do‘konning ushbu yetkazib beruvchiga buyurtmalari shu yerga yuboriladi.',
  'This code has expired. Make a new one in Haydar: Settings → Telegram groups.':
    'Bu kodning muddati tugagan. Haydarda yangisini yarating: Sozlamalar → Telegram guruhlari.',
  'Connected to <b>{bakery}</b> for <b>{contractor}</b>.':
    '<b>{bakery}</b>ga <b>{contractor}</b> uchun ulandi.',
  "Here the store's admins write their orders as usual and confirm them with one tap, and its deliveries are posted.":
    'Bu yerda doʻkon adminlari buyurtmani odatdagidek yozadi va bir bosishda tasdiqlaydi, yetkazib berishlar ham shu yerga yoziladi.',
  'Connected to <b>{bakery}</b>.': '<b>{bakery}</b>ga ulandi.',
  "Every store's deliveries are posted here.":
    'Barcha doʻkonlarning yetkazib berishlari shu yerga yoziladi.',
  'Send /help to see how to order.': 'Qanday buyurtma berishni bilish uchun /help yuboring.',
  'Only the store’s admins can order.': 'Faqat doʻkon adminlari buyurtma bera oladi.',
  'No number: {line}': 'Soni yoʻq: {line}',
  'Not found: {name}': 'Topilmadi: {name}',
  'Which one? {name}: {options}': 'Qaysi biri? {name}: {options}',
  'Products you can order:': 'Buyurtma qilish mumkin boʻlgan mahsulotlar:',
  'Nothing was ordered. Send /order again.':
    'Hech narsa buyurtma qilinmadi. /order ni qayta yuboring.',
  Confirm: 'Tasdiqlash',
  Cancel: 'Bekor qilish',
  'This order was already answered.': 'Bu buyurtmaga allaqachon javob berilgan.',
  'Order for {date} cancelled. Nothing was sent.':
    '{date} uchun buyurtma bekor qilindi. Hech narsa yuborilmadi.',
  'This order expired. Send /order again.': 'Bu buyurtma muddati tugadi. /order ni qayta yuboring.',
  '<b>Order placed for {date}</b>': '<b>{date} uchun buyurtma berildi</b>',
  'There is already an order for {date}. Change it in the Haydar app.':
    '{date} uchun buyurtma allaqachon bor. Uni Haydar ilovasida oʻzgartiring.',
  'Something went wrong. Nothing was ordered.': 'Xatolik yuz berdi. Hech narsa buyurtma qilinmadi.',
  'Not ordered.': 'Buyurtma qilinmadi.',
  'Not in the product list, not ordered: {names}':
    'Mahsulotlar roʻyxatida yoʻq, buyurtma qilinmadi: {names}',
  'Or just write your order here as usual: I read it and reply with Confirm.':
    'Yoki buyurtmangizni bu yerga odatdagidek yozing: men uni oʻqib, Tasdiqlash tugmasi bilan javob beraman.',
  'A client sent a transfer of <b>{amount} won</b> to check.':
    'Mijoz tekshirish uchun <b>{amount} von</b> oʻtkazma yubordi.',
  'The bank SMS did not confirm a transfer of <b>{amount} won</b> (sender {sender}). The client added a screenshot and may leave on a waiting pass: check it by hand.':
    'Bank SMS <b>{amount} von</b> oʻtkazmani (joʻnatuvchi {sender}) tasdiqlamadi. Mijoz skrinshot qoʻshdi va kutish ruxsatnomasi bilan chiqib ketishi mumkin: qoʻlda tekshiring.',
  'A transfer of <b>{amount} won</b> was approved, but the depositor {depositor} differs from {sender}.':
    '<b>{amount} von</b> oʻtkazma tasdiqlandi, lekin yuboruvchi {depositor} {sender} dan farq qiladi.',
  'A transfer of <b>{amount} won</b> was approved, but the deposit was <b>{paid} won</b> (depositor {depositor}, order name {sender}).':
    '<b>{amount} von</b> o‘tkazma tasdiqlandi, lekin tushum <b>{paid} von</b> edi (yuboruvchi {depositor}, buyurtma nomi {sender}).',
  'A client cancelled an order for pickup.': 'Mijoz olib ketish buyurtmasini bekor qildi.',
  'A client ordered for pickup. Open Handheld checkout.':
    'Mijoz olib ketish uchun buyurtma berdi. Qo‘lda hisob-kitobni oching.',
  'Your order is ready to pick up.': 'Buyurtmangiz tayyor, olib ketishingiz mumkin.',
  'The store could not take your pickup order: {reason}':
    'Doʻkon buyurtmangizni qabul qila olmadi: {reason}',
  'The store could not take your pickup order.': 'Doʻkon buyurtmangizni qabul qila olmadi.',
  'What you asked for is in the store now: {text}': 'Siz soʻragan mahsulot doʻkonga keldi: {text}',
  'The store will not bring in {text}: {note}': 'Doʻkon {text} mahsulotini olib kelmaydi: {note}',
  'The store will not bring in {text}.': 'Doʻkon {text} mahsulotini olib kelmaydi.',
  'A client took <b>{amount} won</b> of items to pay later, by {day}.':
    'Mijoz <b>{amount} von</b>lik mahsulotni {day}gacha toʻlash sharti bilan oldi.',
  'A reminder: please send <b>{amount} won</b> to {store} today for the items you took.':
    'Eslatma: olgan mahsulotlaringiz uchun bugun {store}ga <b>{amount} von</b> yuboring.',
  'The store marked your <b>{amount} won</b> as paid. Thank you.':
    'Doʻkon <b>{amount} von</b>ni toʻlangan deb belgiladi. Rahmat.',
  'The store closed your Pay later purchase of <b>{amount} won</b>. You owe nothing for it.':
    'Doʻkon <b>{amount} von</b>lik keyin toʻlash xaridingizni yopdi. U uchun qarzingiz yoʻq.',
  'A client asked for a refund.': 'Mijoz pulni qaytarishni soʻradi.',
  'A coupon of <b>{amount} won</b> was approved by a bank SMS, but the deposit was <b>{paid} won</b> (depositor {depositor}). Glance at it in Payments → Coupons.':
    '<b>{amount} von</b> kupon bank SMS orqali tasdiqlandi, lekin tushum <b>{paid} von</b> edi (yuboruvchi {depositor}). Toʻlovlar → Kuponlar boʻlimida koʻrib chiqing.',
  'A coupon of <b>{amount} won</b> was approved by a bank SMS, but the depositor {depositor} differs from {sender}. Glance at it in Payments → Coupons.':
    '<b>{amount} von</b> kupon bank SMS orqali tasdiqlandi, lekin yuboruvchi {depositor} {sender} dan farq qiladi. Toʻlovlar → Kuponlar boʻlimida koʻrib chiqing.',
  'A shopper scanned a barcode that is not in your products: <b>{code}</b>. Open it to register the product.':
    'Xaridor mahsulotlaringizda yoʻq shtrix-kodni skanerladi: <b>{code}</b>. Mahsulotni roʻyxatga olish uchun oching.',
  'New message from {name}: {preview}': '{name}dan yangi xabar: {preview}',
  'Your transfer of <b>{amount} won</b> was approved. Your pass is ready, and you earned {points} points.':
    '<b>{amount} von</b> oʻtkazmangiz tasdiqlandi. Chiptangiz tayyor, {points} ball oldingiz.',
  'Your transfer of <b>{amount} won</b> was approved. Your pass is ready.':
    '<b>{amount} von</b> oʻtkazmangiz tasdiqlandi. Chiptangiz tayyor.',
  'Your transfer of <b>{amount} won</b> was not approved: {reason}':
    '<b>{amount} von</b> oʻtkazmangiz tasdiqlanmadi: {reason}',
  'Your transfer of <b>{amount} won</b> was not approved.':
    '<b>{amount} von</b> oʻtkazmangiz tasdiqlanmadi.',
  'Your coupon of <b>{value} won</b> is ready to use.':
    '<b>{value} von</b> kuponingizdan foydalanish mumkin.',
  'Your coupon payment of <b>{amount} won</b> was not approved: {reason}':
    '<b>{amount} von</b> kupon toʻlovingiz tasdiqlanmadi: {reason}',
  'Your coupon payment of <b>{amount} won</b> was not approved.':
    '<b>{amount} von</b> kupon toʻlovingiz tasdiqlanmadi.',
  'Your refund was approved.': 'Pulni qaytarish tasdiqlandi.',
  'Your refund was not approved: {reason}': 'Pulni qaytarish tasdiqlanmadi: {reason}',
  'Your refund was not approved.': 'Pulni qaytarish tasdiqlanmadi.',
  'New message from the store: {preview}': 'Doʻkondan yangi xabar: {preview}',
  'You got <b>{points} points</b>. You now have {balance}.':
    '<b>{points} ball</b> oldingiz. Endi sizda {balance} ball bor.',
  'This bot sends your Haydar notifications.\n\nTo connect, open <b>Settings</b> in the Haydar app and press <b>Connect Telegram</b>.\nSend /stop to stop the messages.':
    'Bu bot Haydar bildirishnomalaringizni yuboradi.\n\nUlash uchun Haydar ilovasida <b>Sozlamalar</b>ni oching va <b>Telegramni ulash</b>ni bosing.\nXabarlarni toʻxtatish uchun /stop yuboring.',
  'This link has expired. Press <b>Connect Telegram</b> in the Haydar app again.':
    'Bu havolaning muddati tugagan. Haydar ilovasida <b>Telegramni ulash</b>ni qayta bosing.',
  'Connected to Haydar as <b>{name}</b>. Your notifications will arrive here.\nSend /stop to stop them.':
    'Haydarga <b>{name}</b> sifatida ulandingiz. Bildirishnomalar shu yerga keladi.\nToʻxtatish uchun /stop yuboring.',
  'This link was already used.': 'Bu havola allaqachon ishlatilgan.',
  'Stopped. Connect again from Settings in the Haydar app.':
    'Toʻxtatildi. Haydar ilovasidagi Sozlamalardan qayta ulang.',
  'Disconnected from Haydar. You will not get messages here any more.':
    'Haydardan uzildi. Bu yerga boshqa xabar kelmaydi.',
  // Decided 2026-12-11 (owner): one chat may serve a client account and a store account.
  'This account was disconnected. Your other Haydar account still sends its messages here.':
    'Bu hisob uzildi. Boshqa Haydar hisobingiz xabarlari shu yerga kelishda davom etadi.',
  HayPay: 'HayPay',
  'Open HayPay': 'HayPay’ni ochish',
  'Store app': 'Doʻkon ilovasi',
  // Decided 2026-12-10 (owner): the store bot in distributors' groups and channels.
  'This bot posts deliveries and the catalog of a Haydar supplier. To connect this chat, make a code in Haydar: Organization → Telegram groups and channels.':
    'Bu bot Haydar yetkazib beruvchisining yetkazib berishlari va katalogini joylaydi. Bu chatni ulash uchun Haydarda kod yarating: Tashkilot → Telegram guruhlari va kanallari.',
  'Open the catalog': 'Katalogni ochish',
  Catalog: 'Katalog',
  'No products to show right now.': 'Hozircha koʻrsatadigan mahsulot yoʻq.',
  // Decided 2026-12-12 (owner): Add by email on the Staff page.
  'You are invited to {org} on Haydar Systems':
    'Siz Haydar Systemsdagi {org} ga taklif qilindingiz',
  'Hello,\n\n{name} invited you to join {org} on Haydar Systems as {role}. To accept, open this link within {days} days, then sign up or sign in with this email address:\n\n{link}\n\nIf you did not expect this, ignore this email.':
    'Salom.\n\n{name} sizni Haydar Systemsdagi {org} ga {role} sifatida taklif qildi. Qabul qilish uchun ushbu havolani {days} kun ichida oching, soʻng shu email manzili bilan roʻyxatdan oʻting yoki kiring:\n\n{link}\n\nAgar buni kutmagan boʻlsangiz, bu xatni eʼtiborsiz qoldiring.',
  'You were added to {org} on Haydar Systems': 'Siz Haydar Systemsdagi {org} ga qoʻshildingiz',
  'Hello {person},\n\n{name} added you to {org} on Haydar Systems as {role}. Sign in to start. If you belong to more than one organization, switch to {org} at the top of the app.':
    'Salom, {person}.\n\n{name} sizni Haydar Systemsdagi {org} ga {role} sifatida qoʻshdi. Boshlash uchun kiring. Agar bir nechta tashkilotga aʼzo boʻlsangiz, ilova tepasida {org} ga oʻting.',
  'an admin': 'admin',
  'a manager': 'menejer',
  'a staff member': 'xodim',
};

// Decided 2026-12-15 (owner): Russian for the whole system.
const RU: Record<string, string> = {
  '{store} gave you a membership until {day}. You see member prices now.':
    'Магазин {store} подарил вам членство до {day}. Теперь вы видите цены для членов.',
  'Your membership at {store} ends on {day}. It does not renew by itself.':
    'Ваше членство в {store} заканчивается {day}. Оно не продлевается само.',
  '{store} ended your membership: {reason}. <b>{amount} won</b> went back to your coupon balance.':
    'Магазин {store} завершил ваше членство: {reason}. <b>{amount} вон</b> вернулись на баланс купонов.',
  '{store} ended your membership: {reason}.': 'Магазин {store} завершил ваше членство: {reason}.',
  '<b>{title}</b>\n{body}': '<b>{title}</b>\n{body}',
  '{item}: {quantity} expire on {date} ({days} days left)':
    '{item}: {quantity} — срок истекает {date} (осталось {days} дн.)',
  '{item}: {quantity} expired on {date}': '{item}: {quantity} — срок истёк {date}',
  'Running out: {items}. {n} to order in all.': 'Заканчивается: {items}. Всего к заказу: {n}.',
  'Near expiry: {near} within {days} days, {expired} already expired.':
    'Скоро истекает: {near} в ближайшие {days} дн., уже просрочено {expired}.',
  'Delivery from {supplier} ({date}) needs items chosen to go into stock: {items}':
    'В доставке от {supplier} ({date}) нужно выбрать позиции для оприходования: {items}',
  'New task: <b>{title}</b>\nDue {due}': 'Новая задача: <b>{title}</b>\nСрок {due}',
  'New task: <b>{title}</b>': 'Новая задача: <b>{title}</b>',
  'Task done with a photo: <b>{title}</b>': 'Задача выполнена с фото: <b>{title}</b>',
  'Done on their own, with a photo: <b>{title}</b>':
    'Сделано по своей инициативе, с фото: <b>{title}</b>',
  '{name} logged that they made nothing on {date}.':
    '{name} записал(а), что ничего не сделал(а) {date}.',
  'A store applied to order from you.': 'Магазин подал заявку на заказы у вас.',
  'Someone applied to join as an employee.': 'Кто-то подал заявку на работу сотрудником.',
  'Not done by {date}: <b>{title}</b> ({who})': 'Не сделано к {date}: <b>{title}</b> ({who})',
  'for {date}': 'на {date}',
  'by {name}': '{name}',
  '<b>{name}</b> applied to join as an employee.':
    '<b>{name}</b> подал(а) заявку на работу сотрудником.',
  '<b>{name}</b> applied to order from you as a store.':
    '<b>{name}</b> подал(а) заявку на заказы у вас как магазин.',
  'Your application was approved. You can sign in and start.':
    'Ваша заявка одобрена. Войдите и начинайте.',
  'Your application was not approved.': 'Ваша заявка не одобрена.',
  '<b>{name}</b> was deleted by its owner. It can be restored within 30 days.':
    '<b>{name}</b> удалена владельцем. Её можно восстановить в течение 30 дней.',
  'Ingredient order: <b>{name}</b> × {quantity} packs':
    'Заказ ингредиента: <b>{name}</b> × {quantity} уп.',
  'An ingredient order was bought. Check it when it arrives.':
    'Заказ ингредиента куплен. Проверьте, когда он придёт.',
  'Arrived and ready to use: <b>{name}</b> × {quantity} packs':
    'Пришло, можно использовать: <b>{name}</b> × {quantity} уп.',
  'Order today: <b>{name}</b>': 'Заказать сегодня: <b>{name}</b>',
  'Ingredient order changed: <b>{name}</b> {from} → {quantity} packs':
    'Заказ ингредиента изменён: <b>{name}</b> {from} → {quantity} уп.',
  'Reminder: <b>{name}</b> × {quantity} packs is still not bought':
    'Напоминание: <b>{name}</b> × {quantity} уп. всё ещё не куплено',
  '{emoji} on your task <b>{title}</b>': '{emoji} к вашей задаче <b>{title}</b>',
  'Comment on <b>{title}</b>: {text}': 'Комментарий к <b>{title}</b>: {text}',
  'A store placed an order.': 'Магазин сделал заказ.',
  '<b>{name}</b> asks you to confirm what was owed on {date}: <b>{amount} won</b>.':
    '<b>{name}</b> просит подтвердить долг на {date}: <b>{amount} вон</b>.',
  '<b>{name}</b> confirmed what was owed on {date}: <b>{amount} won</b>.':
    '<b>{name}</b> подтвердил долг на {date}: <b>{amount} вон</b>.',
  '<b>{name}</b> asks you to look after its list of your products. Open it to accept.':
    '<b>{name}</b> просит вас вести список ваших товаров. Откройте, чтобы принять.',
  '<b>{name}</b> now looks after its list in your Suppliers.':
    '<b>{name}</b> теперь ведёт свой список у вас.',
  '<b>{name}</b> did not take over its list. You manage it as before.':
    '<b>{name}</b> не взял список. Вы ведёте его как раньше.',
  '<b>{name}</b> took back its list. You no longer see it.':
    '<b>{name}</b> забрал свой список. Вы его больше не видите.',
  '<b>{name}</b> no longer looks after its list. You manage it again; nothing was removed.':
    '<b>{name}</b> больше не ведёт свой список. Вы снова ведёте его сами, ничего не удалено.',
  '<b>{name}</b> changed a price: {item}, {from} → <b>{to}</b> won.':
    '<b>{name}</b> изменил цену: {item}, {from} → <b>{to}</b> вон.',
  '<b>{store}</b> placed order #{number}, pickup {date}.':
    '<b>{store}</b> сделал заказ №{number}, самовывоз {date}.',
  '<b>{store}</b> changed order #{number}, pickup {date}.':
    '<b>{store}</b> изменил заказ №{number}, самовывоз {date}.',
  '<b>{store}</b> cancelled order #{number}.': '<b>{store}</b> отменил заказ №{number}.',
  'A store disconnected from you: <b>{name}</b>. Old orders and payments stay.':
    'Магазин отключился от вас: <b>{name}</b>. Старые заказы и платежи сохраняются.',
  'Your order was changed by the bakery.': 'Пекарня изменила ваш заказ.',
  'Your supplier confirmed your order.': 'Поставщик подтвердил ваш заказ.',
  'A stock count is waiting for your approval.': 'Инвентаризация ждёт вашего подтверждения.',
  'Your stock count was approved.': 'Ваша инвентаризация одобрена.',
  'Your stock count was rejected. Please count again.':
    'Ваша инвентаризация отклонена. Пожалуйста, пересчитайте снова.',
  '<b>{name}</b>, {date}: {message}': '<b>{name}</b>, {date}: {message}',
  'Your shift correction for <b>{date}</b> was approved.':
    'Ваше исправление смены за <b>{date}</b> одобрено.',
  'Your shift correction for <b>{date}</b> was not approved.':
    'Ваше исправление смены за <b>{date}</b> не одобрено.',
  'A store asked to change an order.': 'Магазин просит изменить заказ.',
  'Your order change was accepted.': 'Ваше изменение заказа принято.',
  'Change accepted: <b>{product}</b> now {quantity}':
    'Изменение принято: <b>{product}</b> теперь {quantity}',
  'Change not accepted: <b>{product}</b>': 'Изменение не принято: <b>{product}</b>',
  '<b>{seller}</b> asks for payment: the delivery of {date} came to <b>{amount} won</b>. You owe <b>{due} won</b> in total.':
    '<b>{seller}</b> просит оплату: доставка от {date} составила <b>{amount} вон</b>. Всего вы должны <b>{due} вон</b>.',
  'Reminder from <b>{seller}</b>: you owe <b>{due} won</b>. Pay and confirm it in Payments.':
    'Напоминание от <b>{seller}</b>: вы должны <b>{due} вон</b>. Оплатите и подтвердите в разделе «Платежи».',
  'Time to order from <b>{seller}</b> for {date}. Orders close on {day} at {time}; your usual order is ready to check.':
    'Пора заказать у <b>{seller}</b> на {date}. Приём заказов закрывается в {day} в {time}; ваш обычный заказ готов к проверке.',
  'Time to order from <b>{seller}</b> for {date}. Orders close at {time}; your usual order is ready to check.':
    'Пора заказать у <b>{seller}</b> на {date}. Приём заказов закрывается в {time}; ваш обычный заказ готов к проверке.',
  'Your delivery from <b>{seller}</b> is today, expected at {time}.':
    'Ваша доставка от <b>{seller}</b> сегодня, ожидается в {time}.',
  'Reminder: order from <b>{supplier}</b> today. Your usual order is ready to check.':
    'Напоминание: сегодня закажите у <b>{supplier}</b>. Ваш обычный заказ готов к проверке.',
  'Reminder: you owe <b>{supplier}</b> <b>{due} won</b>.':
    'Напоминание: вы должны <b>{supplier}</b> <b>{due} вон</b>.',
  'No tax invoice from <b>{supplier}</b> for {month} yet. Ask for it.':
    'Налогового счёта от <b>{supplier}</b> за {month} ещё нет. Запросите его.',
  'Your delivery from <b>{seller}</b> is today.': 'Ваша доставка от <b>{seller}</b> сегодня.',
  'Your standing order from <b>{seller}</b> for {date} is ready. Check it and place it before {time}.':
    'Ваш постоянный заказ у <b>{seller}</b> на {date} готов. Проверьте и оформите его до {time}.',
  'You are the driver for <b>{store}</b>, delivery {date}.':
    'Вы водитель для <b>{store}</b>, доставка {date}.',
  'You are the loader for <b>{store}</b>, delivery {date}.':
    'Вы грузчик для <b>{store}</b>, доставка {date}.',
  'Your order for {date} is expected at <b>{time}</b>.':
    'Ваш заказ на {date} ожидается в <b>{time}</b>.',
  'A store confirmed a payment of <b>{amount} won</b>. Review it in Finance.':
    'Магазин подтвердил платёж на <b>{amount} вон</b>. Проверьте в Финансах.',
  'Your payment of <b>{amount} won</b> was approved.': 'Ваш платёж на <b>{amount} вон</b> одобрен.',
  'Your payment of <b>{amount} won</b> was not approved: {reason}':
    'Ваш платёж на <b>{amount} вон</b> не одобрен: {reason}',
  'Your supplier logged a payment of <b>{amount} won</b>. It counts in your balance now.':
    'Поставщик записал платёж на <b>{amount} вон</b>. Он уже учтён в вашем балансе.',
  'Your supplier changed a payment from <b>{was} won</b> to <b>{amount} won</b>. It counts in your balance now.':
    'Поставщик изменил платёж с <b>{was} вон</b> на <b>{amount} вон</b>. Он уже учтён в вашем балансе.',
  'Your supplier withdrew a payment of <b>{amount} won</b>. It no longer counts in your balance.':
    'Поставщик отозвал платёж на <b>{amount} вон</b>. Он больше не учитывается в вашем балансе.',
  'The bakery logged a payment of <b>{amount} won</b>. Confirm it in Finance.':
    'Пекарня записала платёж на <b>{amount} вон</b>. Подтвердите в Финансах.',
  'The bakery changed a payment of <b>{amount} won</b>. Confirm it in Finance.':
    'Пекарня изменила платёж на <b>{amount} вон</b>. Подтвердите в Финансах.',
  'A store confirmed the payment of <b>{amount} won</b> you logged.':
    'Магазин подтвердил записанный вами платёж на <b>{amount} вон</b>.',
  'A store did not confirm the payment of <b>{amount} won</b> you logged: {reason}':
    'Магазин не подтвердил записанный вами платёж на <b>{amount} вон</b>: {reason}',
  'A payment of <b>{amount} won</b> was reversed: {reason}':
    'Платёж на <b>{amount} вон</b> отменён: {reason}',
  'Settlement {start} to {end} is closed. Balance: <b>{amount} won</b>':
    'Расчёт с {start} по {end} закрыт. Баланс: <b>{amount} вон</b>',
  'Delivery for <b>{date}</b> is done. Please confirm it.':
    'Доставка на <b>{date}</b> выполнена. Пожалуйста, подтвердите её.',
  'A store asked to change a delivery.': 'Магазин просит изменить доставку.',
  '{name} ended their shift outside the bakery (about {distance} m away).':
    '{name} закончил(а) смену вне пекарни (примерно в {distance} м).',
  '{name} paused outside the bakery (about {distance} m away).':
    '{name} поставил(а) паузу вне пекарни (примерно в {distance} м).',
  '{name} resumed outside the bakery (about {distance} m away).':
    '{name} продолжил(а) вне пекарни (примерно в {distance} м).',
  '{name} logged <b>{quantity} {product}</b> with you on {date}; you logged {logged}. Which is right?':
    '{name} записал(а) с вами <b>{quantity} {product}</b> за {date}; вы записали {logged}. Что верно?',
  'Your team’s <b>{product}</b> for {date} counts as <b>{quantity}</b>.':
    '<b>{product}</b> вашей команды за {date} засчитано как <b>{quantity}</b>.',
  'Your delivery change was approved.': 'Ваше изменение доставки одобрено.',
  'Your delivery change was not approved.': 'Ваше изменение доставки не одобрено.',
  'New delivery time: about <b>{start}–{end}</b>':
    'Новое время доставки: примерно <b>{start}–{end}</b>',
  'You came to work. Start shift': 'Вы пришли на работу. Начните смену',
  'Reset your Haydar Systems password': 'Сброс пароля Haydar Systems',
  'Hello {name},\n\nSomeone asked to reset the password of your Haydar Systems account. To choose a new password, open this link within {minutes} minutes:\n\n{link}\n\nIf it was not you, ignore this email: your password stays the same.':
    'Здравствуйте, {name}!\n\nКто-то запросил сброс пароля вашего аккаунта Haydar Systems. Чтобы задать новый пароль, откройте эту ссылку в течение {minutes} минут:\n\n{link}\n\nЕсли это были не вы, проигнорируйте это письмо: пароль останется прежним.',
  'Your Haydar Systems password was changed': 'Пароль Haydar Systems изменён',
  'Hello {name},\n\nThe password of your Haydar Systems account was just changed with a reset link, and you were signed out everywhere. If it was not you, reset your password again and tell your admin.':
    'Здравствуйте, {name}!\n\nПароль вашего аккаунта Haydar Systems только что изменён по ссылке сброса, и вы вышли на всех устройствах. Если это были не вы, снова сбросьте пароль и сообщите администратору.',
  '<b>Haydar bot in this group</b>': '<b>Бот Haydar в этой группе</b>',
  'To order, send one product per line:': 'Чтобы заказать, отправьте по одному товару в строке:',
  'Add a date on the first line to order for another day: {example}':
    'Чтобы заказать на другой день, укажите дату в первой строке: {example}',
  'Only store admins who connected their Telegram in the app (Settings) can order.':
    'Заказывать могут только администраторы магазина, подключившие Telegram в приложении (Настройки).',
  'A bakery admin connects this group in Haydar: Settings → Telegram groups.':
    'Администратор пекарни подключает эту группу в Haydar: Настройки → Группы Telegram.',
  '<b>Order for {date}</b>': '<b>Заказ на {date}</b>',
  '{name}, press Confirm to send this order.':
    '{name}, нажмите «Подтвердить», чтобы отправить этот заказ.',
  '🚚 <b>Delivery completed</b>': '🚚 <b>Доставка завершена</b>',
  '☑️ <b>Delivery confirmed by the store</b>': '☑️ <b>Доставка подтверждена магазином</b>',
  '✏️ <b>Delivery correction asked</b>': '✏️ <b>Запрошено исправление доставки</b>',
  '✅ <b>Delivery correction approved</b>': '✅ <b>Исправление доставки одобрено</b>',
  '↩️ <b>Delivery correction rejected</b>': '↩️ <b>Исправление доставки отклонено</b>',
  'Asked by the bakery': 'Запрошено пекарней',
  'Asked by the store': 'Запрошено магазином',
  Reason: 'Причина',
  'The delivery stays as it was.': 'Доставка остаётся как была.',
  'not ordered': 'не заказано',
  'of {ordered} ordered': 'из {ordered} заказанных',
  'Total: {delivered} delivered, {ordered} ordered':
    'Итого: доставлено {delivered}, заказано {ordered}',
  'This chat was disconnected from Haydar.': 'Этот чат отключён от Haydar.',
  '🧾 New order <b>#{number}</b> from <b>{store}</b>':
    '🧾 Новый заказ <b>#{number}</b> от <b>{store}</b>',
  '✏️ Order <b>#{number}</b> from <b>{store}</b> was changed':
    '✏️ Заказ <b>#{number}</b> от <b>{store}</b> изменён',
  '❌ Order <b>#{number}</b> from <b>{store}</b> was cancelled':
    '❌ Заказ <b>#{number}</b> от <b>{store}</b> отменён',
  'Pickup: <b>{day}</b>': 'Забрать: <b>{day}</b>',
  pcs: 'шт.',
  box: 'кор.',
  'Note: {note}': 'Примечание: {note}',
  'Out of stock or a different price? Mark it on the order link below.':
    'Нет в наличии или другая цена? Отметьте это по ссылке на заказ ниже.',
  'Open the order': 'Открыть заказ',
  'Connected: <b>{store}</b> → <b>{supplier}</b>.':
    'Подключено: <b>{store}</b> → <b>{supplier}</b>.',
  "This store's orders for this supplier are posted here.":
    'Заказы этого магазина этому поставщику будут публиковаться здесь.',
  'This code has expired. Make a new one in Haydar: Settings → Telegram groups.':
    'Срок действия кода истёк. Создайте новый в Haydar: Настройки → Группы Telegram.',
  'Connected to <b>{bakery}</b> for <b>{contractor}</b>.':
    'Подключено к <b>{bakery}</b> для <b>{contractor}</b>.',
  "Here the store's admins write their orders as usual and confirm them with one tap, and its deliveries are posted.":
    'Здесь администраторы магазина пишут заказы как обычно и подтверждают их одним нажатием, а его доставки публикуются.',
  'Connected to <b>{bakery}</b>.': 'Подключено к <b>{bakery}</b>.',
  "Every store's deliveries are posted here.": 'Здесь публикуются доставки всех магазинов.',
  'Send /help to see how to order.': 'Отправьте /help, чтобы узнать, как заказывать.',
  'Only the store’s admins can order.': 'Заказывать могут только администраторы магазина.',
  'No number: {line}': 'Нет числа: {line}',
  'Not found: {name}': 'Не найдено: {name}',
  'Which one? {name}: {options}': 'Какой именно? {name}: {options}',
  'Products you can order:': 'Товары, которые можно заказать:',
  'Nothing was ordered. Send /order again.': 'Ничего не заказано. Отправьте /order ещё раз.',
  Confirm: 'Подтвердить',
  Cancel: 'Отмена',
  'This order was already answered.': 'На этот заказ уже ответили.',
  'Order for {date} cancelled. Nothing was sent.': 'Заказ на {date} отменён. Ничего не отправлено.',
  'This order expired. Send /order again.': 'Срок заказа истёк. Отправьте /order ещё раз.',
  '<b>Order placed for {date}</b>': '<b>Заказ оформлен на {date}</b>',
  'There is already an order for {date}. Change it in the Haydar app.':
    'На {date} уже есть заказ. Измените его в приложении Haydar.',
  'Something went wrong. Nothing was ordered.': 'Что-то пошло не так. Ничего не заказано.',
  'Not ordered.': 'Не заказано.',
  'Not in the product list, not ordered: {names}': 'Нет в списке товаров, не заказано: {names}',
  'Or just write your order here as usual: I read it and reply with Confirm.':
    'Или просто напишите здесь заказ как обычно: я прочитаю его и отвечу кнопкой «Подтвердить».',
  'A client sent a transfer of <b>{amount} won</b> to check.':
    'Клиент отправил перевод на <b>{amount} вон</b> для проверки.',
  'The bank SMS did not confirm a transfer of <b>{amount} won</b> (sender {sender}). The client added a screenshot and may leave on a waiting pass: check it by hand.':
    'Банковское SMS не подтвердило перевод на <b>{amount} вон</b> (отправитель {sender}). Клиент добавил скриншот и может уйти по пропуску ожидания: проверьте вручную.',
  'A transfer of <b>{amount} won</b> was approved, but the depositor {depositor} differs from {sender}.':
    'Перевод на <b>{amount} вон</b> одобрен, но отправитель {depositor} отличается от {sender}.',
  'A transfer of <b>{amount} won</b> was approved, but the deposit was <b>{paid} won</b> (depositor {depositor}, order name {sender}).':
    'Перевод на <b>{amount} вон</b> одобрен, но поступило <b>{paid} вон</b> (отправитель {depositor}, имя в заказе {sender}).',
  'A client cancelled an order for pickup.': 'Клиент отменил заказ на самовывоз.',
  'A client ordered for pickup. Open Handheld checkout.':
    'Клиент сделал заказ на самовывоз. Откройте «Кассу на телефоне».',
  'Your order is ready to pick up.': 'Ваш заказ готов, можно забирать.',
  'The store could not take your pickup order: {reason}':
    'Магазин не смог принять ваш заказ: {reason}',
  'The store could not take your pickup order.': 'Магазин не смог принять ваш заказ.',
  'What you asked for is in the store now: {text}': 'То, что вы просили, уже в магазине: {text}',
  'The store will not bring in {text}: {note}': 'Магазин не будет привозить {text}: {note}',
  'The store will not bring in {text}.': 'Магазин не будет привозить {text}.',
  'A client took <b>{amount} won</b> of items to pay later, by {day}.':
    'Клиент взял товары на <b>{amount} вон</b> с оплатой позже, до {day}.',
  'A reminder: please send <b>{amount} won</b> to {store} today for the items you took.':
    'Напоминание: отправьте сегодня <b>{amount} вон</b> в {store} за взятые товары.',
  'The store marked your <b>{amount} won</b> as paid. Thank you.':
    'Магазин отметил ваши <b>{amount} вон</b> как оплаченные. Спасибо.',
  'The store closed your Pay later purchase of <b>{amount} won</b>. You owe nothing for it.':
    'Магазин закрыл вашу покупку «Оплатить позже» на <b>{amount} вон</b>. Вы за неё ничего не должны.',
  'A client asked for a refund.': 'Клиент попросил возврат.',
  'A coupon of <b>{amount} won</b> was approved by a bank SMS, but the deposit was <b>{paid} won</b> (depositor {depositor}). Glance at it in Payments → Coupons.':
    'Купон на <b>{amount} вон</b> одобрен по банковскому SMS, но поступило <b>{paid} вон</b> (отправитель {depositor}). Проверьте в разделе Платежи → Купоны.',
  'A coupon of <b>{amount} won</b> was approved by a bank SMS, but the depositor {depositor} differs from {sender}. Glance at it in Payments → Coupons.':
    'Купон на <b>{amount} вон</b> одобрен по банковскому SMS, но отправитель {depositor} отличается от {sender}. Проверьте в разделе Платежи → Купоны.',
  'A shopper scanned a barcode that is not in your products: <b>{code}</b>. Open it to register the product.':
    'Покупатель отсканировал штрихкод, которого нет в ваших товарах: <b>{code}</b>. Откройте, чтобы зарегистрировать товар.',
  'New message from {name}: {preview}': 'Новое сообщение от {name}: {preview}',
  'Your transfer of <b>{amount} won</b> was approved. Your pass is ready, and you earned {points} points.':
    'Ваш перевод на <b>{amount} вон</b> одобрен. Пропуск готов, вам начислено {points} баллов.',
  'Your transfer of <b>{amount} won</b> was approved. Your pass is ready.':
    'Ваш перевод на <b>{amount} вон</b> одобрен. Пропуск готов.',
  'Your transfer of <b>{amount} won</b> was not approved: {reason}':
    'Ваш перевод на <b>{amount} вон</b> не одобрен: {reason}',
  'Your transfer of <b>{amount} won</b> was not approved.':
    'Ваш перевод на <b>{amount} вон</b> не одобрен.',
  'Your coupon of <b>{value} won</b> is ready to use.':
    'Ваш купон на <b>{value} вон</b> готов к использованию.',
  'Your coupon payment of <b>{amount} won</b> was not approved: {reason}':
    'Ваша оплата купона на <b>{amount} вон</b> не одобрена: {reason}',
  'Your coupon payment of <b>{amount} won</b> was not approved.':
    'Ваша оплата купона на <b>{amount} вон</b> не одобрена.',
  'Your refund was approved.': 'Ваш возврат одобрен.',
  'Your refund was not approved: {reason}': 'Ваш возврат не одобрен: {reason}',
  'Your refund was not approved.': 'Ваш возврат не одобрен.',
  'New message from the store: {preview}': 'Новое сообщение от магазина: {preview}',
  'You got <b>{points} points</b>. You now have {balance}.':
    'Вы получили <b>{points} баллов</b>. Теперь у вас {balance}.',
  'This bot sends your Haydar notifications.\n\nTo connect, open <b>Settings</b> in the Haydar app and press <b>Connect Telegram</b>.\nSend /stop to stop the messages.':
    'Этот бот присылает ваши уведомления Haydar.\n\nЧтобы подключиться, откройте <b>Настройки</b> в приложении Haydar и нажмите <b>Подключить Telegram</b>.\nОтправьте /stop, чтобы остановить сообщения.',
  'This link has expired. Press <b>Connect Telegram</b> in the Haydar app again.':
    'Срок действия ссылки истёк. Нажмите <b>Подключить Telegram</b> в приложении Haydar ещё раз.',
  'Connected to Haydar as <b>{name}</b>. Your notifications will arrive here.\nSend /stop to stop them.':
    'Вы подключены к Haydar как <b>{name}</b>. Уведомления будут приходить сюда.\nОтправьте /stop, чтобы их остановить.',
  'This link was already used.': 'Эта ссылка уже использована.',
  'Stopped. Connect again from Settings in the Haydar app.':
    'Остановлено. Подключитесь снова в Настройках приложения Haydar.',
  'Disconnected from Haydar. You will not get messages here any more.':
    'Отключено от Haydar. Сюда больше не будут приходить сообщения.',
  'This account was disconnected. Your other Haydar account still sends its messages here.':
    'Этот аккаунт отключён. Ваш другой аккаунт Haydar по-прежнему присылает сюда сообщения.',
  HayPay: 'HayPay',
  'Open HayPay': 'Открыть HayPay',
  'Store app': 'Приложение магазина',
  'This bot posts deliveries and the catalog of a Haydar supplier. To connect this chat, make a code in Haydar: Organization → Telegram groups and channels.':
    'Этот бот публикует доставки и каталог поставщика Haydar. Чтобы подключить этот чат, создайте код в Haydar: Организация → Группы и каналы Telegram.',
  'Open the catalog': 'Открыть каталог',
  Catalog: 'Каталог',
  'No products to show right now.': 'Сейчас нет товаров для показа.',
  'You are invited to {org} on Haydar Systems': 'Вас пригласили в {org} в Haydar Systems',
  'Hello,\n\n{name} invited you to join {org} on Haydar Systems as {role}. To accept, open this link within {days} days, then sign up or sign in with this email address:\n\n{link}\n\nIf you did not expect this, ignore this email.':
    'Здравствуйте!\n\n{name} приглашает вас в {org} в Haydar Systems как {role}. Чтобы принять приглашение, откройте эту ссылку в течение {days} дней, затем зарегистрируйтесь или войдите с этим адресом email:\n\n{link}\n\nЕсли вы этого не ждали, проигнорируйте письмо.',
  'You were added to {org} on Haydar Systems': 'Вас добавили в {org} в Haydar Systems',
  'Hello {person},\n\n{name} added you to {org} on Haydar Systems as {role}. Sign in to start. If you belong to more than one organization, switch to {org} at the top of the app.':
    'Здравствуйте, {person}!\n\n{name} добавил(а) вас в {org} в Haydar Systems как {role}. Войдите, чтобы начать. Если вы состоите в нескольких организациях, переключитесь на {org} вверху приложения.',
  'an admin': 'администратор',
  'a manager': 'менеджер',
  'a staff member': 'сотрудник',
};

export const SERVER_TEXT: Record<Exclude<Locale, 'en'>, Record<string, string>> = {
  ko: KO,
  uz: UZ,
  ru: RU,
};

export function translate(
  template: string,
  locale?: string | null,
  vars: Record<string, string> = {},
): string {
  const dict = locale === 'ko' || locale === 'uz' || locale === 'ru' ? SERVER_TEXT[locale] : null;
  const text = dict?.[template] ?? template;
  return text.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? vars[k]! : m));
}
