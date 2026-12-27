// Finds sentences worth a second look. Fixed patterns, no judgement about the lender: a match says
// "read this part again", and no match does not say that the offer is safe.

const NOT_BEFORE = /(?:tanpa|tidak|tidak akan|bebas|bukan|no|not|never|without|won't|don't|zero)\s+(?:\S+\s+){0,2}$/;

export const TRAPS = [
  { id: 'contacts', level: 'danger', re: /(?:akses|mengakses|membaca|access(?:es)?|reads?)\b(?:[^.\n]|\.(?=\d)){0,50}?(?:kontak|contacts?|galeri|gallery|photos?|foto|sms|call log)/g },
  { id: 'payFirst', level: 'danger', re: /(?:transfer|bayar|setor|kirim|pay|deposit|send)\b(?:[^.\n]|\.(?=\d)){0,60}?(?:sebelum (?:dana |pinjaman )?(?:di)?cair\w*|agar (?:dana |pinjaman )?cair|before (?:the |your )?(?:loan|funds?|money|disbursement)\b)/g },
  { id: 'shaming', level: 'danger', re: /(?:menghubungi|hubungi|memberi ?tahu|contact|notify|call)\b(?:[^.\n]|\.(?=\d)){0,40}?(?:keluarga|teman|atasan|kerabat|rekan|family|friends|employer|relatives)/g },
  { id: 'guaranteed', level: 'danger', re: /(?:pasti|dijamin|100%) (?:cair|disetujui|acc)|tanpa (?:bi checking|slik|verifikasi|ktp)|no (?:credit|background) checks?|guaranteed approval/g, always: true },
  { id: 'change', level: 'warn', re: /(?:berubah|diubah|mengubah|ubah)\b(?:[^.\n]|\.(?=\d)){0,50}?(?:sewaktu-waktu|tanpa pemberitahuan)|sewaktu-waktu\b(?:[^.\n]|\.(?=\d)){0,40}?(?:berubah|diubah|mengubah)|change\b(?:[^.\n]|\.(?=\d)){0,60}?(?:at any time|without (?:prior )?notice)/g },
  { id: 'rollover', level: 'warn', re: /(?:diperpanjang|perpanjangan|perpanjang)\b(?:[^.\n]|\.(?=\d)){0,25}?otomatis|otomatis\b(?:[^.\n]|\.(?=\d)){0,20}?(?:diperpanjang|perpanjang)|(?:automatically|auto)[ -](?:renew|extend|roll)\w*/g },
  { id: 'dailyPenalty', level: 'warn', re: /(?:denda|penalt[iy]|late fees?|keterlambatan)\b[^\n;]{0,45}?(?:per hari|\/ ?hari|setiap hari|harian|per day|a day|daily|each day)/g },
  { id: 'zero', level: 'warn', re: /(?:bunga|cicilan) 0 ?%|(?<![\d.,])0 ?% (?:bunga|interest|instal?lments?|cicilan)|tanpa bunga|interest[- ]free/g, always: true },
  { id: 'deducted', level: 'warn', re: /(?:dipotong|memotong|potongan)\b(?:[^.\n]|\.(?=\d)){0,50}|deducted (?:from|upfront|before)(?:[^.\n]|\.(?=\d)){0,40}/g },
  { id: 'insurance', level: 'warn', re: /(?:wajib|otomatis|termasuk|mandatory|required|includes?)\b(?:[^.\n]|\.(?=\d)){0,25}?(?:asuransi|insurance)/g },
  { id: 'early', level: 'warn', re: /(?:pelunasan (?:dipercepat|awal|lebih awal|lebih cepat)|early (?:repayment|payoff|settlement))\b(?:[^.\n]|\.(?=\d)){0,60}?(?:denda|penalti|biaya|tetap|fee|penalty|full|no (?:discount|reduction))/g },
  { id: 'autodebit', level: 'warn', re: /auto[ -]?debe?[ti]t?\b|automatically (?:charge|debit)\w*/g },
  { id: 'privateChannel', level: 'warn', re: /\bapk\b|wa\.me|(?:via|lewat|chat|hubungi|through|on) (?:wa|whatsapp|telegram)\b/g },
  { id: 'rush', level: 'warn', re: /hari ini saja|buruan|waktu terbatas|promo terbatas|today only|last chance|limited time|hurry|ends tonight/g },
];

/** Every matching sentence once per kind: [{ id, level, quote }], the serious ones first. */
export function findTraps(input) {
  const text = String(input).slice(0, 6000);
  const low = text.toLowerCase();
  // A few letters change length in lower case; quote the lowered text then, so the cut stays right.
  const source = low.length === text.length ? text : low;
  const found = [];
  for (const { id, level, re, always } of TRAPS) {
    for (const m of low.matchAll(re)) {
      const clause = low.slice(0, m.index).split(/[.,;\n]/).pop();
      if (!always && NOT_BEFORE.test(clause)) continue;
      found.push({ id, level, quote: source.slice(m.index, m.index + m[0].length).trim() });
      break;
    }
  }
  return found.sort((a, b) => (a.level === b.level ? 0 : a.level === 'danger' ? -1 : 1));
}
