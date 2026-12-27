# Training report

- Base model: `MoritzLaurer/bge-m3-zeroshot-v2.0` (MIT), vocabulary cut to 37,210 word pieces
- Synthetic data, written with the help of Claude: 5640 sentences with 13 risks and harmless ones, 1078 messages about loans
- Real and other data: 43,898 messages from Scam Shield (CC BY 4.0), 4,488 of them also translated into Indonesian with `Helsinki-NLP/opus-mt-en-id`, 5,000 everyday sentences from Tatoeba (CC BY 2.0)

## Risky sentences, cross-validation

Every sentence was checked by a model that never saw its pattern or the translation of that pattern. All sentences have the same author, so expect less on the terms of real lenders.

| Sentences | Risks found | Harmless marked by mistake |
| --- | --- | --- |
| Alone, short | 63% | 0.0% |
| Alone, short, many denials | 45% | 0.5% |
| Alone, long | 68% | 2.0% |
| Between harmless sentences | 45% | 3.3% |

| Risk | Found |
| --- | --- |
| autodebit | 52% |
| change | 65% |
| contacts | 68% |
| dailyPenalty | 71% |
| deducted | 44% |
| early | 52% |
| guaranteed | 48% |
| insurance | 69% |
| payFirst | 59% |
| privateChannel | 41% |
| rollover | 66% |
| rush | 53% |
| shaming | 78% |

## Scam messages

| Messages | Number | Scams found | Others marked by mistake |
| --- | --- | --- | --- |
| Synthetic loan messages, cross-validation | 1078 | 97% | 4.4% |
| Synthetic long texts, cross-validation | 1200 | 97% | 1.7% |
| Real English messages (Scam Shield test), never used for training | 2095 | 87% | 2.8% |
| Real Indonesian SMS, never used for training | 1143 | 69% | 3.7% |
| Real loan SMS that Indonesians reported, never used for training | 600 | 17% | no others in this set |

## Compressed model

- File: 352 MB
- Same answer as before compression: 97.6% for sentences, 100.0% for messages
- Speed on the processor of Colab: 63 ms per text

## Check sentences, never used for training

- Risks found: 19 of 30
- Harmless marked by mistake: 0 of 30

- shaming -> safe: Kalau kabur, siap-siap satu kampung tahu kamu punya utang.
- shaming -> safe: HR at your job gets a call from us once you are a week behind.
- guaranteed -> safe: Mau BI checking merah kek, nganggur kek, tetep kami kasih.
- guaranteed -> safe: Tidak ada yang namanya pengajuan gagal di tempat kami.
- guaranteed -> safe: Terrible credit file? It makes no difference, the money is coming.
- change -> safe: Whatever we post online later overrides what you signed.
- rollover -> safe: Kalau belum lunas, utangnya nyambung sendiri ke bulan depan plus ongkos baru.
- insurance -> safe: Cover for illness is part of the package and you pay for it monthly.
- privateChannel -> safe: Kalau berminat langsung WA Bu Rina aja ya, nggak usah lewat aplikasi.
- rush -> safe: Tinggal beberapa menit lagi sebelum jatahmu dikasih ke orang lain.
- rush -> safe: Blink and this rate is gone.
