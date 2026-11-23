// レシートのOCR結果から「合計金額・店名・日付・項目名」を推定する
(function (root) {
  const z2h = s => s
    .replace(/[０-９Ａ-Ｚａ-ｚ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
    .replace(/[，、]/g, ',').replace(/[．。]/g, '.').replace(/[￥]/g, '¥')
    .replace(/[：]/g, ':').replace(/[（]/g, '(').replace(/[）]/g, ')').replace(/[ー－―]/g, m => m)
    .replace(/　/g, ' ');

  // 日本語の文字の間に入る余計な空白を詰める（OCRがよく入れる）
  const squeeze = s => s.replace(/([^\x00-\x7F]) +(?=[^\x00-\x7F])/g, '$1');

  // 行の中の金額らしい数字を取り出す（「1, 234」「1 234」「1.234」も1234とみなす）
  function amounts(line) {
    const t = line
      .replace(/(\d)\s*[,.]\s*(\d{3})(?!\d)/g, '$1$2')
      .replace(/(\d)\s*[,.]\s*(\d{3})(?!\d)/g, '$1$2')
      .replace(/(\d) (?=\d{3}(?!\d))/g, '$1');
    return (t.match(/\d+(?:\.\d+)?/g) || [])
      .filter(x => !x.includes('.'))
      .map(Number).filter(n => n >= 10 && n < 10000000);
  }

  const TOTAL_RULES = [
    { re: /ご?利用総額|お?支払(い)?(金?額|合計)|お会計|合\s*計|総\s*額|請求(金)?額|税込合計/, w: 3 },
    { re: /現\s*計|お買上(げ)?|ご購入額/, w: 2 },
    { re: /小\s*計/, w: 1 }
  ];
  const EXCLUDE = /預|釣|おつり|ポイント|点数|対象|消費税(?!込)|内税|税額|値引|割引|クーポン|返却|TEL|電話|No\.?|番号/i;
  const GAS = /ガソリン|レギュラー|ハイオク|軽油|給油|ENEOS|エネオス|出光|apollo|アポロ|コスモ|シェル|セルフ/i;

  function parseReceipt(raw, unpaidNames) {
    const text = squeeze(z2h(raw || ''));
    const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);

    // 合計金額の候補
    const scored = [];
    lines.forEach((l, i) => {
      if (EXCLUDE.test(l)) return;
      const rule = TOTAL_RULES.find(r => r.re.test(l));
      if (!rule) return;
      let a = amounts(l);
      if (!a.length && lines[i + 1] && !EXCLUDE.test(lines[i + 1])) a = amounts(lines[i + 1]);
      if (a.length) scored.push({ amount: a[a.length - 1], w: rule.w });
    });
    scored.sort((x, y) => y.w - x.w || y.amount - x.amount);

    // ¥・円のついた金額も候補に
    const yenMarked = [];
    lines.forEach(l => {
      if (EXCLUDE.test(l)) return;
      if (/[¥円]|\\\s*\d/.test(l)) amounts(l).forEach(a => yenMarked.push(a));
    });
    yenMarked.sort((a, b) => b - a);

    const cand = [];
    [...scored.map(s => s.amount), ...yenMarked].forEach(a => { if (!cand.includes(a) && a >= 50) cand.push(a); });
    const amount = cand.length ? cand[0] : null;

    // 日付
    let date = '';
    const dm = text.match(/(20\d{2})\s*[年\/.\-]\s*(\d{1,2})\s*[月\/.\-]\s*(\d{1,2})/);
    if (dm) date = `${dm[1]}/${dm[2].padStart(2, '0')}/${dm[3].padStart(2, '0')}`;

    // 店名：上のほうにある、文字が中心の行
    let store = '';
    for (const l of lines.slice(0, 8)) {
      if (/領収|レシート|receipt|TEL|電話|〒|ありがと|いらっしゃ|毎度|様|\d{2,}[-‐]\d{2,}|20\d{2}/i.test(l)) continue;
      const letters = (l.match(/[ぁ-んァ-ヶ一-龠A-Za-z]/g) || []).length;
      if (letters >= 2 && letters / l.replace(/\s/g, '').length >= 0.5) { store = l.replace(/\s{2,}/g, ' ').slice(0, 30); break; }
    }

    // ガソリン
    const isGas = GAS.test(text);
    let liters = '';
    const lm = text.match(/(\d{1,3}\.\d{1,2})\s*(L|ℓ|l|リットル|Ｌ)/);
    if (lm) liters = lm[1] + 'L';

    // 未払いの項目に当てはまるものがあれば反映先の候補に
    let target = null;
    (unpaidNames || []).forEach(u => {
      if (target) return;
      const key = u.name.replace(/代$/, '');
      if ((isGas && /ガソリン|給油/.test(u.name)) || (key.length >= 2 && text.includes(key))) target = u.id;
    });

    const name = isGas ? 'ガソリン代' : (store || 'レシート');
    const memo = [date, store, liters].filter(Boolean).join(' ');
    return { amount, candidates: cand.slice(0, 6), date, store, isGas, liters, name, memo, target, text };
  }

  root.parseReceipt = parseReceipt;
  if (typeof module !== 'undefined') module.exports = { parseReceipt };
})(typeof window !== 'undefined' ? window : globalThis);
