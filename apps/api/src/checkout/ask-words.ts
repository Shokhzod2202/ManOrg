import { fold as foldText } from '../market/search-text';

/** Folded, with Korean syllables kept whole, so 가 is not found inside 각. */
const fold = (text: string) => foldText(text).normalize('NFC');

/**
 * Roadmap "Store AI for shoppers", base version. A question becomes the words to look for in the
 * store's own product names: filler words go ("do you have", "есть ли", "bormi", "있어요"), and common
 * food words match in the other languages, because names are often in one language only. This only
 * widens the search; every answer still comes from the store's products.
 */
const FILLER = new Set(
  (
    'do you have is there any a an the in stock store shop here how much price cost of for i want need ' +
    'looking where can get buy some and or please what are it ' +
    'есть ли у вас в наличии магазине магазин сколько стоит цена где найти купить хочу нужен нужна нужно ' +
    'мне и или пожалуйста какая какой почем а на ' +
    'bormi bor sizda sizlarda menga kerak qancha turadi narxi narx necha pul qayerda qani dokonda va yoki ' +
    'iltimos olmoqchiman qanaqa ' +
    '있어요 있나요 있습니까 있나 얼마 얼마예요 얼마에요 얼마인가요 가격 가격이 어디 어디에 어디에요 주세요 매장에 매장 ' +
    '그리고 재고'
  )
    .split(' ')
    .map(fold),
);

/** One line, one thing, in English, Russian, Uzbek and Korean. */
const SAME: string[][] = [
  ['rice', 'рис', 'guruch', '쌀'],
  ['bread', 'хлеб', 'лепешка', 'non', '빵'],
  ['milk', 'молоко', 'sut', '우유'],
  ['egg', 'eggs', 'яйца', 'яйцо', 'tuxum', '계란', '달걀'],
  ['beef', 'говядина', 'mol goshti', '소고기', '쇠고기'],
  ['lamb', 'mutton', 'баранина', 'qoy goshti', '양고기'],
  ['chicken', 'курица', 'куриный', 'tovuq', '닭', '치킨'],
  ['meat', 'мясо', 'gosht', '고기'],
  ['sausage', 'sausages', 'колбаса', 'сосиски', 'kolbasa', 'sosiska', '소시지'],
  ['date', 'dates', 'финики', 'xurmo', '대추야자'],
  ['tea', 'чай', 'choy', '홍차', '녹차'],
  ['coffee', 'кофе', 'qahva', 'kofe', '커피'],
  ['sugar', 'сахар', 'shakar', '설탕'],
  ['salt', 'соль', 'tuz', '소금'],
  ['flour', 'мука', 'un', '밀가루'],
  ['oil', 'масло', 'yog', '식용유', '기름'],
  ['butter', 'сливочное масло', 'sariyog', '버터'],
  ['cheese', 'сыр', 'pishloq', '치즈'],
  ['yogurt', 'йогурт', 'qatiq', 'yogurt', '요거트', '요구르트'],
  ['honey', 'мед', 'asal', '꿀'],
  ['water', 'вода', 'suv', '물', '생수'],
  ['juice', 'сок', 'sharbat', '주스'],
  ['noodle', 'noodles', 'лапша', 'lagmon', 'ugra', '라면', '국수'],
  ['pasta', 'макароны', 'makaron', '파스타'],
  ['potato', 'potatoes', 'картофель', 'картошка', 'kartoshka', '감자'],
  ['onion', 'onions', 'лук', 'piyoz', '양파'],
  ['carrot', 'carrots', 'морковь', 'sabzi', '당근'],
  ['tomato', 'tomatoes', 'помидор', 'томат', 'pomidor', '토마토'],
  ['cucumber', 'огурец', 'огурцы', 'bodring', '오이'],
  ['garlic', 'чеснок', 'sarimsoq', '마늘'],
  ['olive', 'olives', 'оливки', 'маслины', 'zaytun', '올리브'],
  ['apple', 'apples', 'яблоко', 'яблоки', 'olma', '사과'],
  ['fish', 'рыба', 'baliq', '생선'],
  ['chickpea', 'chickpeas', 'нут', 'noxat', '병아리콩'],
  ['bean', 'beans', 'фасоль', 'loviya', '콩'],
  ['lentil', 'lentils', 'чечевица', 'yasmiq', '렌틸콩'],
  ['spice', 'spices', 'специи', 'приправа', 'ziravor', '향신료'],
  ['cookie', 'cookies', 'печенье', 'pechene', '쿠키', '과자'],
  ['chocolate', 'шоколад', 'shokolad', '초콜릿'],
  ['candy', 'candies', 'конфеты', 'konfet', '사탕'],
  ['ice cream', 'мороженое', 'muzqaymoq', '아이스크림'],
  ['nut', 'nuts', 'орехи', 'yongoq', '견과'],
  ['dumpling', 'dumplings', 'пельмени', 'манты', 'chuchvara', 'manti', '만두'],
].map((g) => g.map(fold));

/** Each entry is one word of the question, with every way it may be written in a product name. */
export function askWords(question: string): string[][] {
  let text = ` ${fold(question)} `;
  const out: string[][] = [];
  // Two-word names first ("ice cream", "mol goshti"), so their parts are not looked for alone.
  for (const group of SAME) {
    const long = group.find((w) => w.includes(' ') && text.includes(` ${w} `));
    if (!long) continue;
    out.push(group);
    text = text.replace(` ${long} `, ' ');
  }
  for (const w of text.split(' ').filter(Boolean)) {
    if (FILLER.has(w)) continue;
    out.push(SAME.find((g) => g.includes(w)) ?? [w]);
  }
  return out;
}

/**
 * How well a name fits: the share of the question's words it has, 0 when none. A word of one or two
 * Latin or Cyrillic letters must be a whole word, so "un" (flour) does not find "Sunflower".
 */
export function askScore(words: string[][], name: string): number {
  if (!words.length) return 0;
  const hay = ` ${fold(name)} `;
  const hit = words.filter((ways) =>
    ways.some((w) =>
      /^[\p{sc=Latin}\p{sc=Cyrillic}]{1,3}$/u.test(w) ? hay.includes(` ${w} `) : hay.includes(w),
    ),
  ).length;
  return hit / words.length;
}
